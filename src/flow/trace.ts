import { TeachingModel, type Readout } from './numerics'
import { fmt, bytes, clamp, seq, GiB } from '../atlas/address'
import {
  configure,
  inputIds,
  modelNames,
  planModel,
  matchPrefix,
  split,
  isMoe,
  isHla,
  type ModelPlan,
  type Scenario,
  type Source,
  type Prefix,
} from './scenario'
import { BlockPool, advanceNeighbors, neighbors, type Engine, type JobState, type PageRef } from './resources'

export const phases = [
  '引擎准备',
  '请求进入',
  '等待与调度',
  '缓存匹配',
  '资源分配',
  '数据准备',
  'Prefill',
  '首个输出',
  'Decode',
  '完成与回收',
]
export const lanes = ['Scheduler', 'Worker', 'Storage', 'Device'] as const
export type Lane = (typeof lanes)[number]
export type Depth = 0 | 1 | 2 | 3 | 4 | 5
export type Focus =
  | 'fleet'
  | 'board'
  | 'chip'
  | 'engine'
  | 'pool'
  | 'transfer'
  | 'layout'
  | 'tensor'
  | 'forward'
  | 'logits'
  | 'reduce'
  | 'attention'
  | 'bits'
export const levels: Record<Focus, Depth> = {
  fleet: 0,
  board: 1,
  chip: 1,
  engine: 2,
  pool: 3,
  transfer: 3,
  layout: 3,
  tensor: 4,
  forward: 4,
  logits: 5,
  reduce: 2,
  attention: 5,
  bits: 5,
}
export const focusNames: Record<Focus, string> = {
  fleet: '集群',
  board: '服务器',
  chip: '计算封装',
  engine: '引擎',
  pool: '块表',
  transfer: '传输',
  layout: '布局分组',
  tensor: '张量',
  forward: '本轮前向',
  logits: '输出投影',
  reduce: '并行通信',
  attention: 'Attention',
  bits: '字节',
}
export type TaskKind =
  | 'control'
  | 'queue'
  | 'read'
  | 'h2d'
  | 'wait'
  | 'compute'
  | 'collective'
  | 'sample'
  | 'write'
  | 'send'
  | 'encode'
export type Task = {
  id: number
  lane: Lane
  kind: TaskKind
  name: string
  start: number
  end: number
  job: number
  collective?: 'TP' | 'PP' | 'EP'
  engine: Engine
  block?: number
  bytes?: number
  layer?: number
  rank?: number
  replicas?: number
  /** Other leg of the same D2H → storage operation. */
  peer?: number
  source?: string
  target?: string
}
/** A wide symmetric read may use one interval for adjacent TP ranks.
 * bytes is per rank for a ranked task, aggregate for an unranked one. */
export function involvesRank(t: Task, rank: number) {
  return t.rank === undefined || (rank >= t.rank && rank < t.rank + (t.replicas ?? 1))
}
export function aggregateBytes(task: Task) {
  return (task.bytes ?? 0) * (task.replicas ?? 1)
}
export type Snapshot = {
  engine: Engine
  status: string
  round: number
  accounted: number
  ready: number
  processed: number
  generated: number[]
  pages: PageRef[]
  senderPages: PageRef[]
  others: JobState[]
  peerPages: PageRef[]
  used: number
  scheduled: number
  occupied: number
  need: number
  written: number[]
  transferring: number[]
  failed: boolean
  invalid: number[]
  lastGrant: number[]
  retired: number[]
}
export type Kind =
  | 'boot'
  | 'entry'
  | 'encode'
  | 'queue'
  | 'lookup'
  | 'allocate'
  | 'dispatch'
  | 'wait'
  | 'receive'
  | 'resume'
  | 'preempt'
  | 'layerLoad'
  | 'prefill'
  | 'collective'
  | 'save'
  | 'sample'
  | 'first'
  | 'handoff'
  | 'decode'
  | 'draft'
  | 'output'
  | 'finish'
  | 'drain'
  | 'release'
  | 'reject'
export type ExecutionEvent = {
  id: number
  key: string
  phase: number
  kind: Kind
  actor: string
  title: string
  reason: string
  effect: string
  at: number
  end: number
  focus: Focus
  state: Snapshot
  dependsOn: number[]
  anchor: number
  tasks: number[]
  /** Half-open range of the input positions confirmed by this forward pass. */
  work?: [number, number]
  /** Draft counts exclude the target model's correction or bonus token. */
  evicted?: number[]
  verification?: { proposed: number; accepted: number }
  /** The last binding at release. These rows are no longer owned by R17. */
  returned?: PageRef[]
}
/** The generated ID enters the next forward pass, never the round that
 * sampled it. Keep current query coordinates accessible during its reduction. */
export function forwardFor(r: RequestTrace, e: ExecutionEvent) {
  if (e.work) return e
  if (e.kind === 'collective') return r.events[e.id - 1]
}
export function trackedPositions(r: RequestTrace, e: ExecutionEvent) {
  return Math.max(
    r.input.length + Math.max(0, e.state.generated.length - 1),
    Math.min(r.input.length + e.state.generated.length, forwardFor(r, e)?.work?.[1] ?? 0),
  )
}
export function eventQuery(r: RequestTrace, e: ExecutionEvent) {
  const end = forwardFor(r, e)?.work?.[1]
  return Math.min(end ?? Infinity, trackedPositions(r, e)) - 1
}

export type RequestTrace = {
  scenario: Scenario
  plan: ModelPlan
  prefix: Prefix
  events: ExecutionEvent[]
  tasks: Task[]
  storageRead: number
  h2d: number
  input: number[]
  /** Complete replay data. Snapshots expose only the generated prefix. */
  tokens: number[]
  model: TeachingModel
  readouts: Readout[]
  start: number
  end: number
  first: number | null
  outputAt: number[]
  saveEnd: number
  recomputed: number
}

type Detail = Pick<
  ExecutionEvent,
  | 'phase'
  | 'kind'
  | 'actor'
  | 'title'
  | 'reason'
  | 'effect'
  | 'focus'
  | 'work'
  | 'evicted'
  | 'verification'
  | 'returned'
>
const initialState = (engine: Engine, jobs: JobState[]): Snapshot => ({
  engine,
  status: '初始化',
  round: 0,
  accounted: 0,
  ready: 0,
  processed: 0,
  generated: [],
  pages: [],
  senderPages: [],
  others: jobs,
  peerPages: [],
  used: 0,
  scheduled: 0,
  occupied: 0,
  need: 0,
  written: [],
  transferring: [],
  failed: false,
  invalid: [],
  lastGrant: [],
  retired: [],
})
export const transferMs = (count: number, bw: number) => (count / GiB / bw) * 1000
export function metrics(r: RequestTrace) {
  const ttft = r.first === null ? null : r.first - r.start
  const last = r.outputAt.at(-1)
  const tpot = r.outputAt.length > 1 ? (last! - r.first!) / (r.outputAt.length - 1) : null
  return { ttft, tpot, last, loads: r.storageRead, h2d: r.h2d }
}

export const ms = (n: number) => fmt(n) + ' ms'
export const engineName = (engine: Engine) => ({ P: 'Prefill', D: 'Decode', M: 'EngineCore' })[engine]

// Each decision captures immutable state at its left boundary. Physical
// operations can overlap decisions and are aligned by their own time ranges.
class Execution {
  readonly c: Scenario
  readonly p: ModelPlan
  readonly prefix: Prefix
  readonly events: ExecutionEvent[] = []
  readonly tasks: Task[] = []
  readonly outputAt: number[] = []
  readonly model: TeachingModel
  readonly tokens: number[]
  readonly readouts: Readout[] = []
  readonly jobs: JobState[]
  readonly state: Snapshot
  readonly writes: { block: number; end: number; engine: Engine }[] = []
  pool: BlockPool
  now = 0
  recomputed = 0
  private sender?: { pool: BlockPool; until: number }
  private readonly latest = new Map<Kind, number>()
  private readonly occurrences = new Map<Kind, number>()
  constructor(s: Scenario) {
    this.c = configure(s, {})
    this.tokens = [...inputIds(this.c)]
    this.p = planModel(this.c)
    this.model = new TeachingModel(this.c,this.p,this.tokens)
    this.prefix = matchPrefix(this.c, this.p)
    this.jobs = neighbors(this.c)
    this.state = initialState(split(this.c.deployment) ? 'P' : 'M', this.jobs)
    this.pool = new BlockPool(this.state.engine, this.p.pages, this.c.block, this.p.groups)
    this.state.need = this.c.input.length
  }
  task(lane: Lane, kind: TaskKind, name: string, start: number, end: number, extra: Partial<Task> = {}) {
    if (end <= start) return
    this.tasks.push({
      id: this.tasks.length,
      lane,
      kind,
      name,
      start,
      end,
      job: 17,
      engine: this.state.engine,
      ...extra,
    })
  }
  emit(d: Detail, duration = 0.03, lane: Lane = 'Scheduler', type: TaskKind = 'control') {
    const at = this.now,
      end = at + Math.max(0.002, duration)
    const id = this.events.length
    this.task(lane, type, d.title, at, end)
    const ordinal = this.occurrences.get(d.kind) ?? 0
    this.occurrences.set(d.kind, ordinal + 1)
    const s = this.state
    if (this.sender && at >= this.sender.until) {
      this.sender.pool.release(17)
      this.sender = undefined
    }
    const state = {
      ...s,
      senderPages: this.sender?.pool.pages(17) ?? [],
      generated: [...s.generated],
      pages: this.pool.pages(17),
      peerPages: this.jobs.flatMap((job) => (job.replica ? [] : this.pool.pages(job.id))),
      others: this.jobs.map((j) => ({ ...j })),
      occupied: this.pool.occupied,
      written: this.writes.filter((t) => t.end <= at).map((t) => t.block),
    }
    const dependencies = new Set<number>()
    const prior = (...kinds: Kind[]) => {
      const index = Math.max(...kinds.map((kind) => this.latest.get(kind) ?? -1))
      if (index >= 0) dependencies.add(index)
    }
    // Causality is distinct from display order. A submitted background
    // save, for example, is not a barrier for the next compute chunk.
    switch (d.kind) {
      case 'queue':
        prior('entry', 'encode', 'handoff', 'resume', 'receive', 'output', 'first', 'collective', 'prefill')
        break
      case 'prefill':
        prior('queue')
        prior('allocate', 'layerLoad', 'resume', 'receive')
        break
      case 'sample':
        prior('collective', 'prefill')
        break
      case 'handoff':
        prior('first', 'encode', 'drain', 'prefill')
        prior('allocate')
        break
      case 'drain':
        prior('save')
        prior('finish', 'collective', 'prefill')
        break
      case 'decode':
        prior('first', 'output')
        prior('queue', 'allocate', 'draft')
        break
      case 'release':
        prior('reject', 'finish', 'drain')
        prior('save')
        break
      default:
        if (id) dependencies.add(id - 1)
    }
    this.latest.set(d.kind, id)
    this.events.push({
      ...d,
      id,
      key: d.kind + '-' + ordinal,
      at,
      end,
      state,
      dependsOn: [...dependencies],
      anchor: d.work?.[0] ?? s.processed,
      tasks: [],
    })
    this.now = end
  }
  background(budget: number, duration: number) {
    const consumed = advanceNeighbors(this.jobs, this.c, this.pool, budget)
    for (const job of this.jobs)
      if (job.used)
        this.task(
          'Device',
          'queue',
          `R${job.id} · ${job.status} +${job.used}`,
          this.now,
          this.now + duration,
          { job: job.id },
        )
    return consumed
  }
  reserve(end: number, load = false) {
    const s = this.state
    const changes = this.pool.allocate(s.processed, end, this.jobs)
    s.lastGrant = changes.granted.map((r) => r.id)
    s.retired = changes.retired.map((r) => r.id)
    if (changes.evicted.length) {
      s.status = '回收低优先级页'
      this.emit({
        phase: 2,
        kind: 'preempt',
        evicted: changes.evicted,
        actor: 'Scheduler',
        title: '显存不足，抢占队尾',
        reason: `本轮申请超过可用页数。暂停 ${changes.evicted.map((id) => 'R' + id).join('、')}，收回该副本中的页。`,
        effect: '已生成的 token 保留，重入时重新构建此前的 KV。',
        focus: 'pool',
      })
    }
    if (!changes.fits) {
      s.status = '容量不足'
      this.emit({
        phase: 4,
        kind: 'reject',
        actor: 'KV Cache Manager',
        title: '这一轮无法分配物理页',
        reason: `单卡池可用 ${this.pool.capacity} 页。清退后台请求后仍放不下本次申请。`,
        effect: '在对照运行中增加 HBM 预算、缩短分块或调整并行布局。',
        focus: 'pool',
      })
      return false
    }
    if (changes.granted.length || changes.retired.length || load) {
      s.status = load ? '预留外部目标页' : '页表已更新'
      this.emit({
        phase: 4,
        kind: 'allocate',
        actor: 'KV Cache Manager',
        title: load ? '先分配，后交付' : '为本轮更新块表',
        reason:
          changes.granted.length && changes.granted.length <= 5
            ? `${changes.granted.map((pg) => `G${pg.group} 的 B${pg.block} → P${pg.id}`).join('，')}。${changes.retired.length ? '同时撤下 ' + changes.retired.length + ' 页。' : ''}`
            : `${this.p.groups.length} 个缓存组按各自规则管理页。新分配 ${s.lastGrant.length} 页，撤下 ${s.retired.length} 页。`,
        effect: load
          ? '目标地址已确定。外部页在交付前不进入可复用前缀。'
          : '本轮沿用已有映射，只为缺少的逻辑块分配新页。槽号 = 页号 × 块长 + 页内偏移。',
        focus: 'pool',
      })
    }
    return true
  }

  prepare() {
    const { c, p, prefix: h, state: s } = this
    const n = c.input.length
    this.emit(
      {
        phase: 0,
        kind: 'boot',
        actor: 'EngineCore',
        title: '建立缓存布局',
        reason: `${modelNames[c.model]} 在每个执行 Rank 注册缓存。${p.groups.length} 个组，每个物理块 ID 预算 ${bytes(p.poolWidth)}。`,
        effect: `每 Rank 的 KV 池为 ${c.poolMiB} MiB。按页取整可容纳 ${p.pages} 页，P0 保留为空块，可分配 ${Math.max(0, p.pages - 1)} 页。`,
        focus: 'board',
      },
      0.02,
    )
    s.status = '已接收'
    this.emit(
      {
        phase: 1,
        kind: 'entry',
        actor: split(c.deployment) ? 'Router' : 'API Server',
        title: 'R17 进入推理系统',
        reason: `输入 ${fmt(n)} 个 token，最多生成 ${c.output} 个。${split(c.deployment) ? '路由器先分配 Prefill 实例。' : '请求已分配给 DP 0 的 EngineCore。'}`,
        effect: c.media
          ? '先准备媒体表示，再与文本位置一起进入调度。'
          : `传入已分词的 ID。前 ${Math.floor(n / c.block)} 个完整块可计算前缀键，${n % c.block ? '尾部 ' + (n % c.block) + ' 个位置尚未封块。' : '恰好对齐块边界。'}`,
        focus: split(c.deployment) || c.deployment === 'cluster' ? 'fleet' : 'engine',
      },
      0.06,
    )
    if (c.media) {
      s.status = c.mediaHit ? '复用媒体表示' : '编码媒体'
      const enc = c.mediaHit ? 0.05 : 1.8
      this.emit(
        {
          phase: 1,
          kind: 'encode',
          actor: c.deployment === 'epd' ? 'Encoder 实例' : 'Encoder',
          title: c.mediaHit ? '复用相同媒体的编码结果' : '为媒体生成编码表示',
          reason: c.mediaHit
            ? '媒体身份和预处理条件均匹配，跳过编码。'
            : '编码缓存未命中，先计算媒体特征并绑定对应输入区间。',
          effect:
            c.deployment === 'epd'
              ? '编码结果由 E 端交给 P 端，独立于后续的 P/D KV 交接。'
              : '后续调度同时受文本和媒体计算依赖约束。',
          focus: c.deployment === 'epd' ? 'fleet' : 'board',
        },
        enc,
        'Device',
        'encode',
      )
      if (c.deployment === 'epd') {
        const span = 0.02 + transferMs(524288, c.network)
        this.task('Device', 'send', '媒体特征', this.now, this.now + span, {
          source: 'E',
          target: 'P',
          bytes: 524288,
        })
        this.emit(
          {
            phase: 1,
            kind: 'handoff',
            actor: 'Encoder → Prefill',
            title: '向 P 端交付媒体表示',
            reason: '教学输入为 64 个特征位置，每个位置 4096 个 BF16 分量。',
            effect: 'P 端收到 512 KiB 特征后才能继续。',
            focus: 'fleet',
          },
          span,
          'Worker',
          'wait',
        )
      }
    }
    s.round = 1
    s.status = 'WAITING'
    this.emit(
      {
        phase: 2,
        kind: 'queue',
        actor: 'Scheduler',
        title: '调度器检查等待队列',
        reason: `本轮预算 ${c.budget} 个位置，每个请求的 Prefill 上限 ${c.chunk}。同批还有 ${this.jobs.length} 条请求。`,
        effect: '先查本地 APC，再从本地命中边界向外查找连续前缀。由查询结果决定本轮是否给 R17 分配计算预算。',
        focus: 'engine',
      },
      0.035,
    )
    const pending = seq(Math.ceil(h.credit / c.block)).map((i) => i + h.local / c.block)
    s.ready = s.processed = s.accounted = h.local
    s.need = n - h.local
    const localOk = this.pool.allocate(0, h.local, this.jobs).fits
    if (!localOk) {
      s.ready = s.processed = s.accounted = 0
      s.need = n
      s.status = '容量不足'
      this.emit({
        phase: 4,
        kind: 'reject',
        actor: 'BlockPool',
        title: '初始驻留超过块池容量',
        reason: '当前显存预算无法放下指定的本地历史。',
        effect: '增大单 Rank 容量或减少 HBM 预热块。',
        focus: 'pool',
      })
      return false
    }
    s.status = '已查询'
    this.emit(
      {
        phase: 3,
        kind: 'lookup',
        actor: c.strategy === 'Off' ? 'KV Cache Manager' : 'Scheduler Connector',
        title: h.credit ? '找到可复用的前缀' : h.local ? '本地已有连续前缀' : '从首个位置开始计算',
        reason: `本地 ${h.local}，外部原始匹配 ${h.queried}，可计入 ${h.credit}。${c.fault === 'missing' || c.fault === 'rank' ? `B${c.faultBlock} ${c.fault === 'rank' ? '存在已知 Rank 缺口' : '缺失'}，连续查找停止。` : ''}`,
        effect: h.credit
          ? `外部要交付 ${pending.length} 个整块，成功后只需计算 ${n - h.local - h.credit} 个输入位置。`
          : '无需外部加载。没有外部数据传输也可以继续前向。',
        focus: 'pool',
      },
      c.strategy === 'Off' ? 0.02 : 0.09,
    )
    if (!pending.length) return true
    if (!this.reserve(h.local + h.credit, true)) return false
    s.transferring = pending
    // Direct parks R17 in schedule() before build_connector_meta() hands
    // the load plan to workers. Credit is bookkeeping, not a valid prefix.
    if (c.strategy === 'Direct') s.accounted = h.local + h.credit
    s.status = '已下发元数据'
    this.emit(
      {
        phase: 4,
        kind: 'dispatch',
        actor: 'Scheduler → Worker',
        title: '绑定外部键与目标页',
        reason: `将 ${pending.length > 6 ? 'B' + pending[0] + '–B' + pending.at(-1) : pending.map((i) => 'B' + i).join('、')} 的外部标识与本轮分配结果配对，提交给 ${p.rankCount} 个执行 Rank。`,
        effect:
          c.strategy === 'Layerwise'
            ? '首层在前向开始时发起，后续层按依赖提交。'
            : `调度器预记到 ${s.accounted}，本轮给 R17 的计算预算为 0。下发的是键与页号，Worker 随后提交加载。`,
        focus: 'engine',
      },
      0.035,
    )
    if (c.strategy === 'Layerwise') return true
    s.status = 'WAITING_FOR_REMOTE_KVS'
    const end = this.loadTasks(this.now, pending)
    const wait = end - this.now
    s.used = this.background(c.budget, wait)
    this.emit(
      {
        phase: 5,
        kind: 'wait',
        actor: 'Scheduler · Worker',
        title: '等待外部 KV',
        reason: `调度器已记到 ${s.accounted}，当前能直接使用的只有 ${s.ready} 个位置。R17 本轮前向为 0。`,
        effect: s.used
          ? `其他请求仍占用本轮 ${s.used} 个计算位置。${this.jobs
              .filter((j) => !j.replica && j.used > 0)
              .slice(0, 4)
              .map((j) => 'R' + j.id + ' ' + j.status + ' ' + j.used)
              .join('，')}。`
          : '等待目标数据交付，期间已预留的页仍占用显存。',
        focus: 'transfer',
      },
      wait,
      'Worker',
      'wait',
    )
    return this.receive()
  }

  // Storage and copy links are serialized per rank. Different ranks run in
  // parallel. Delay one requested layer without stretching unrelated copies.
  loadTasks(start: number, blocks: number[], layer?: number) {
    const { c, p, prefix } = this
    let end = start
    const byLayer = layer !== undefined
    const factor = c.fault === 'slow' && layer === Math.min(16, p.layers - 1) ? 8 : 1
    // The fixture has identical bandwidth for each rank. Share the
    // schedule of large fan-outs but keep PP stages and blocks distinct.
    const replicas = blocks.length * p.shardCount * p.rankCount > 2048 ? c.tp : 1
    for (let r = 0; r < p.rankCount; r += replicas) {
      if (byLayer && Math.floor(r / c.tp) !== Math.floor(layer / p.layersPerStage)) continue
      let time = start + 0.012
      const readBlock = (b: number, source: Source, size: number, label: string) => {
        const extra = { block: b, rank: r, replicas, layer }
        if (source === 'SSD') {
          const span = 0.018 + transferMs(size, c.bandwidth) * factor
          this.task('Storage', 'read', label + ' 读取', time, time + span, {
            ...extra,
            bytes: size,
            source: c.backend,
            target: 'DRAM',
          })
          time += span
        }
        const span = 0.008 + transferMs(size, 32)
        this.task('Device', 'h2d', label + ' → HBM', time, time + span, {
          ...extra,
          bytes: size,
          source: 'DRAM',
          target: 'HBM',
        })
        time += span
      }
      for (const b of blocks)
        readBlock(
          b,
          prefix.sources[b],
          byLayer ? p.shardBytes : p.objectBytes,
          `B${b}${byLayer ? ' L' + layer : ''}`,
        )
      if (!byLayer && (c.model === 'v4' || isHla(c.model))) {
        const size = p.groups
          .filter((g) => g.kind === 'SWA' || g.kind === 'State')
          .reduce(
            (sum, g) =>
              sum + g.page * g.layers.length * (g.kind === 'SWA' ? Math.ceil(g.window / c.block) : 1),
            0,
          )
        readBlock(
          blocks.at(-1)!,
          prefix.sources[blocks.at(-1)!],
          size,
          c.model === 'v4' ? 'WA 窗口' : '状态快照',
        )
      }
      end = Math.max(end, time)
    }
    return end
  }

  receive() {
    const { c, state: s, prefix: h } = this
    const failure = c.fault === 'fail' || c.fault === 'abort'
    s.failed = failure
    if (failure)
      s.invalid = this.pool
        .pages(17)
        .filter((p) => s.transferring.includes(p.block))
        .map((p) => p.id)
    s.transferring = []
    s.status = failure ? '回执无效' : '已交付'
    if (!failure) s.ready = h.local + h.credit
    s.need = c.input.length - s.ready
    this.emit(
      {
        phase: 5,
        kind: 'receive',
        actor: 'Worker → EngineCore',
        title: failure ? '任务结束，目标页无效' : '必要数据已交付',
        reason: failure
          ? `R17 进入完成集合，但本次加载报告 ${s.invalid.length} 个无效页。完成回执不能证明数据可用。`
          : `本地与外部的可用范围合计 ${s.ready} 个位置。已核对必要 Rank 的完成状态。`,
        effect: failure
          ? c.fault === 'abort'
            ? '失败策略要求终止本次推理。'
            : '调度器要撤销没有有效 KV 支撑的前缀额度。'
          : '完成集合允许调度器在下一次调度时接回 R17。此时尚未开始下一段前向。',
        focus: 'pool',
      },
      0.026,
      'Worker',
    )
    if (c.fault === 'abort') {
      s.status = 'FAILED'
      this.emit({
        phase: 9,
        kind: 'reject',
        actor: 'EngineCore',
        title: '请求因读取失败终止',
        reason: '实验指定终止策略，本次没有生成输出。',
        effect: '释放该请求已经绑定的页。',
        focus: 'engine',
      })
      return false
    }
    s.accounted = s.processed = s.ready
    s.need = c.input.length - s.ready
    s.status = c.strategy === 'Direct' ? '可重新调度' : '逐层依赖已满足'
    this.emit({
      phase: 5,
      kind: 'resume',
      actor: c.strategy === 'Layerwise' ? 'Worker' : 'Scheduler',
      title: failure ? '回滚到有效前缀' : '确认有效前缀',
      reason: failure
        ? `保留前 ${h.local} 个位置，撤回 ${h.credit} 个位置的复用额度。`
        : `确认前 ${s.ready} 个位置有效，将完整页加入本地前缀缓存，R17 回到等待队列。`,
      effect: `还要计算 ${s.need} 个输入位置。${failure ? '撤销无效前缀的额度，重算后才能读取。普通 I/O 异常清理本请求的外部保存元数据。' : '复用省下了这些位置的前向，它们的 K/V 仍可被后面的查询读取。'}`,
      focus: 'engine',
    })
    return true
  }

  queue(amount: number, decode: boolean) {
    const { c, state: s } = this
    s.round++
    s.scheduled = amount
    s.used = amount
    s.status = decode ? 'Decode' : 'Prefill'
    const remaining = this.background(c.budget - amount, 0.032)
    const offset = s.transferring.length ? this.prefix.local + this.prefix.credit : s.processed
    s.used += remaining
    this.emit(
      {
        phase: decode ? 8 : 2,
        kind: 'queue',
        actor: 'Scheduler',
        title: decode
          ? `第 ${s.generated.length} 轮 Decode 调度`
          : `调度 Prefill · 位置 ${offset + 1}–${offset + amount}`,
        reason: `本轮预算 ${c.budget}，R17 使用 ${amount}，同副本其他请求使用 ${remaining}，余量 ${c.budget - s.used}。`,
        effect: decode
          ? '上次采样的 token 作为下一次前向输入，先检查 KV 追加位置。'
          : '检查当前分块需要的页，已有页可直接续写。',
        focus: 'engine',
      },
      0.032,
    )
  }

  save(from: number, to: number) {
    const { state: s, c, p } = this
    // A failed load without a missing-block hint drops RequestMeta in
    // update_connector_output(). Decode alone never creates prompt dump keys.
    if (c.strategy === 'Off' || s.engine === 'D' || s.failed || from >= c.input.length) return
    to = Math.min(to, c.input.length)
    const before = this.writes.length
    for (let b = Math.floor(from / c.block); b < Math.floor(to / c.block); b++) {
      if (this.writes.some((w) => w.block === b && w.engine === s.engine)) continue
      const begin = this.now
      const copy = 0.014 + transferMs(p.blockBytes, 32)
      const write = 0.018 + transferMs(p.objectBytes, c.bandwidth * 0.5)
      const first = this.tasks.length
      this.task('Device', 'write', `B${b} · D2H`, begin, begin + copy, {
        peer: first + 1,
        block: b,
        bytes: p.blockBytes * p.rankCount,
        source: 'HBM',
        target: 'DRAM',
      })
      this.task('Storage', 'write', `发布 B${b}`, begin + copy, begin + copy + write, {
        peer: first,
        block: b,
        bytes: p.objectBytes * p.rankCount,
        source: 'DRAM',
        target: c.backend,
      })
      this.writes.push({ block: b, end: begin + copy + write, engine: s.engine })
    }
    const added = this.writes.slice(before)
    if (added.length) s.status = '保存已提交'
    if (added.length)
      this.emit(
        {
          phase: s.generated.length ? 8 : 6,
          kind: 'save',
          actor: 'Worker Connector',
          title: '异步写回完整块',
          reason: `${added.map((w) => 'B' + w.block).join('、')} 已填满。将设备段聚集到主机缓冲，再写入 ${c.backend}。`,
          effect: '先做 D2H，再发布完整对象。下一轮前向无需等待写回，页引用由请求持有至回报完成。',
          focus: 'transfer',
        },
        0.011,
        'Worker',
      )
  }

  prefill() {
    const { c, p, state: s, prefix: h } = this
    let layerwise = s.transferring.length > 0
    const n = c.input.length
    while (s.processed < n) {
      const from = layerwise ? h.local + h.credit : s.processed
      const amount = Math.min(n - from, c.chunk, c.budget)
      this.queue(amount, false)
      if (!this.reserve(from + amount)) return false
      const time = forwardMs(c, p, amount, from, false)
      if (layerwise) {
        // An attention layer waits for its own shard and issues the next
        // read before computing. Expose the waits independently in the lanes.
        const blocks = s.transferring
        s.status = '首层等待'
        const first = this.loadTasks(this.now, blocks, 0)
        this.emit(
          {
            phase: 5,
            kind: 'layerLoad',
            actor: 'Worker · L0',
            title: '等待第一层数据',
            reason: '逐层路径进入 Worker 前向。第一层没有上一层的计算可以掩盖读取。',
            effect: '首层就绪后，提交 L1 预读，再执行 L0。等待发生在每层的 Attention 入口。',
            focus: 'transfer',
          },
          first - this.now,
          'Worker',
          'wait',
        )
        layerwise = false
        if (c.fault === 'fail' || c.fault === 'abort') {
          if (!this.receive()) return false
          continue
        }
        let t = this.now,
          exposed = 0
        for (let l = 0; l < p.layers; l++) {
          const next = l + 1 < p.layers ? this.loadTasks(t, blocks, l + 1) : t
          const end = t + time / p.layers
          this.task('Device', 'compute', '前向 L' + l, t, end, { layer: l })
          if (next > end) {
            this.task('Worker', 'wait', '等待 L' + (l + 1), end, next, { layer: l + 1 })
            exposed += next - end
          }
          t = Math.max(next, end)
        }
        s.status = '层间预读'
        this.emit(
          {
            phase: 6,
            kind: 'prefill',
            work: [from, from + amount],
            actor: 'Model Runner',
            title: '把读取与计算交错执行',
            reason: `${p.layers} 层依次执行，预读下一层。本轮处理 [${from}, ${from + amount})。`,
            effect: `除首层外，暴露等待 ${ms(exposed)}。逐层依赖满足后，才提交整轮进度。`,
            focus: 'forward',
          },
          t - this.now,
          'Worker',
          'control',
        )
        s.transferring = []
        s.ready = from
      } else {
        s.status = 'Prefill'
        this.emit(
          {
            phase: 6,
            kind: 'prefill',
            work: [from, from + amount],
            actor: 'Model Runner',
            title: `计算位置 ${from + 1}–${from + amount}`,
            reason: `本轮 ${amount} 个查询经过 ${p.layers} 层。${from ? '旧位置 1–' + from + ' 提供历史状态。' : '本轮从首个位置开始。'}新增 K/V 只写入本轮目标槽。`,
            effect: `${c.tp * c.pp * c.ep > 1 ? '并行计算汇合后，' : '本轮提交后，'}有效边界推进到 ${from + amount}。${from + amount < n ? '还需处理 ' + (n - from - amount) + ' 个输入位置。' : '下一步用末行结果投影到词表。'}`,
            focus: 'forward',
          },
          time,
          'Device',
          'compute',
        )
      }
      this.communicate(amount)
      s.ready = s.accounted = s.processed = from + amount
      s.need = n - s.processed
      s.invalid = this.pool
        .pages(17)
        .filter((page) => s.invalid.includes(page.id) && page.block * c.block >= s.processed)
        .map((page) => page.id)
      this.recomputed += amount
      this.save(from, s.processed)
    }
    return true
  }

  communicate(amount: number) {
    const { c, p, state: s } = this
    if (c.tp * c.pp * c.ep <= 1) return
    const traffic = amount * 4096 * 2
    const work = this.events.at(-1)?.work
    const range = work
      ? work[1] - work[0] === 1
        ? '位置 ' + work[1]
        : '位置 ' + (work[0] + 1) + '–' + work[1]
      : ''
    const operations = [
      ...(c.tp > 1
        ? [
            {
              group: 'TP' as const,
              name: 'TP · AllReduce',
              size: ((traffic * 2 * (c.tp - 1)) / c.tp) * p.layers,
            },
          ]
        : []),
      ...(c.pp > 1 ? [{ group: 'PP' as const, name: 'PP · 激活', size: traffic * (c.pp - 1) }] : []),
      ...(c.ep > 1 && isMoe(c.model)
        ? [{ group: 'EP' as const, name: 'EP · All-to-All', size: traffic * 2 * p.layers }]
        : []),
    ]
    let t = this.now
    for (const op of operations) {
      const end = t + 0.009 + transferMs(op.size, c.network)
      this.task('Device', 'collective', op.name, t, end, { bytes: op.size, collective: op.group })
      t = end
    }
    this.emit(
      {
        phase: s.generated.length ? 8 : 6,
        kind: 'collective',
        actor: '并行执行组',
        title: operations.map((o) => o.name.split(' ')[0]).join(' / ') + ' 通信 · ' + range,
        reason:
          operations.map((o) => o.name + ' ' + bytes(o.size)).join('，') +
          '。按隐藏维度 4096 的 BF16 算例合并展示各层通信。',
        effect:
          c.tp > 1 && operations.length === 1
            ? `这里按每层一次环形归约估算每 Rank 的发送量。合并的是 ${amount} 个位置的部分结果，历史 KV 仍留在各自的 Rank。`
            : '完成归约、激活交接或专家分发后，才能确认本轮进度。DP 副本独立处理请求。',
        focus: c.deployment === 'cluster' ? 'fleet' : 'reduce',
      },
      t - this.now,
      'Worker',
      'control',
    )
  }

  output(count: number) {
    const s = this.state
    const first = !s.generated.length
    const added: number[] = []
    for (let i = 0; i < count; i++) {
      const pick = this.model.sample(this.tokens.length-1)
      this.readouts.push(pick)
      this.tokens.push(pick.id)
      added.push(pick.id)
    }
    s.status = first ? '首 token' : '生成中'
    s.generated.push(...added)
    this.outputAt.push(...added.map(() => this.now))
    this.emit(
      {
        phase: first ? 7 : 8,
        kind: first ? 'first' : 'output',
        actor: 'Output Processor',
        title: first ? '首个 token 返回' : `输出 ${s.generated.length} / ${this.c.output}`,
        reason: `生成 ID ${added.join('、')}。${first ? '从最后一个提示位置的输出计算 logits 并采样。' : '本次新增 ' + count + ' 个已确认 token。'}`,
        effect:
          s.generated.length === this.c.output
            ? '达到输出上限。最后返回的 ID 不会再进入下一次前向，也不会产生新的 KV 槽。'
            : `把 ID ${added.at(-1)} 交回调度器。下一次前向才会为位置 ${s.processed + 1} 追加 K/V。`,
        focus: 'engine',
      },
      0.028,
      'Worker',
      'sample',
    )
  }
  handoff() {
    const { c, state: s, p } = this
    const shared = c.handoff === 'shared'
    const n = c.input.length
    const count = shared
      ? Math.floor(Math.min(n - 1, s.failed ? this.prefix.local : n) / c.block)
      : Math.ceil(n / c.block)
    const positions = shared ? count * c.block : n
    const size = count * p.objectBytes * p.rankCount
    const link = shared ? c.bandwidth : c.network
    const previous = this.pool
    s.status = '交接中'
    if (shared) {
      const published = Math.max(this.now, ...this.writes.map((w) => w.end))
      this.emit(
        {
          phase: 5,
          kind: 'drain',
          actor: 'P · UCM Store',
          title: '确认共享前缀可见',
          reason:
            '本算例等待 P 端完整块发布，并假设预热前缀也位于共享命名空间。代理的调用顺序本身不能保证可见。',
          effect: 'D 端用原输入重新查询，尾部仍需本地前向。P 端的占位输出不直接返回客户端。',
          focus: 'transfer',
        },
        published - this.now,
        'Worker',
        'wait',
      )
    }
    if (shared) previous.release(17)
    else this.sender = { pool: previous, until: Infinity }
    this.pool = new BlockPool('D', p.pages, c.block, p.groups)
    s.engine = 'D'
    s.accounted = s.processed = s.ready = 0
    s.need = n
    s.invalid = []
    s.lastGrant = []
    if (shared && count) {
      s.status = 'D 端重新查询'
      this.emit({
        phase: 3,
        kind: 'lookup',
        actor: 'D · Scheduler Connector',
        title: 'D 端查询已发布的前缀',
        reason: `在共享命名空间中重新查找 R17 的历史，命中 ${count} 个完整块，最多计入 ${positions} 个位置。`,
        effect: 'D 端按自己的块表分配目标页，再由 Worker 读取。未封闭的尾块不会作为共享前缀。',
        focus: 'pool',
      })
    }
    if (positions > 0 && !this.reserve(positions, true)) {
      if (this.sender) this.sender.until = Math.max(this.now, ...this.writes.map((w) => w.end))
      return false
    }
    if (!count) {
      s.status = '共享查找未命中'
      this.emit({
        phase: 3,
        kind: 'lookup',
        actor: 'Decode Connector',
        title: 'D 端没有可用整块',
        reason: '提示长度不足一个可复用的完整块。',
        effect: 'D 端从头计算本次输入，不发起存储读取。',
        focus: 'pool',
      })
      return true
    }
    s.transferring = seq(count)
    const handoffMs = 0.044 + transferMs(size / p.rankCount, link)
    const deviceMs = shared ? transferMs(size / p.rankCount, 32) : 0
    if (shared) {
      // A shared-store handoff reads published objects rather than
      // manufacturing a peer-to-peer link or reusing a P-side address.
      const readStep = handoffMs / count,
        copyStep = deviceMs / count
      for (const b of s.transferring) {
        const read = this.now + b * readStep,
          copy = this.now + handoffMs + b * copyStep
        const extra = { bytes: p.objectBytes, block: b, rank: 0, replicas: p.rankCount }
        this.task('Storage', 'read', `D · B${b} 共享存储读取`, read, read + readStep, {
          ...extra,
          source: c.backend,
          target: 'DRAM',
        })
        this.task('Device', 'h2d', `D · B${b} → HBM`, copy, copy + copyStep, {
          ...extra,
          source: 'DRAM',
          target: 'HBM',
        })
      }
    } else {
      this.task('Device', 'send', 'P → D · KV 交接', this.now, this.now + handoffMs, {
        bytes: size,
        source: 'P',
        target: 'D',
      })
    }
    this.emit(
      {
        phase: 5,
        kind: 'handoff',
        actor: shared ? 'P → Store → D' : 'Prefill → Decode',
        title: shared ? 'D 端读取已发布的完整块' : '向 Decode 实例交接 KV',
        reason: shared
          ? `D 端复用 ${count} 个完整块，还需计算 ${n - positions} 个输入位置。`
          : `传输连接器负责当前请求的 ${count} 个分配块。按整页预算 ${bytes(size)}，含末页空槽。UCM 提供的跨请求复用单独计数。`,
        effect: 'D 端使用自己的物理页和地址。P、D 页号即使相同也不能互换。',
        focus: 'fleet',
      },
      handoffMs + deviceMs,
      'Worker',
      'wait',
    )
    // The producer retains the whole request while either consumer can
    // still reference its pages. The Decode pool is already live.
    if (this.sender) this.sender.until = Math.max(this.now, ...this.writes.map((w) => w.end))
    s.ready = s.processed = s.accounted = positions
    s.transferring = []
    s.need = n - positions
    s.status = 'D 端已接收'
    this.emit({
      phase: 5,
      kind: 'receive',
      actor: 'D · Worker',
      title: 'D 端接收完成',
      reason: `D 侧已建立 ${positions} 个位置的有效前缀。`,
      effect: shared ? '重新计算未覆盖的输入，在 D 端采样。' : '接收 P 侧输出，继续下一轮 Decode。',
      focus: 'board',
    })
    return true
  }
  generate() {
    const { c, p, state: s } = this
    const separated = split(c.deployment)
    if (separated && c.handoff === 'shared') {
      if (!this.handoff() || !this.prefill()) return
    }
    s.status = '采样'
    this.emit(
      {
        phase: 7,
        kind: 'sample',
        actor: 'Sampler',
        title: '从最后一行计算 logits',
        reason: `输入已覆盖 ${s.processed} 个位置。用末行结果构造 16 个教学候选的 logits，取最高分作为首个输出。`,
        effect:
          'Attention 的权重分布在历史位置上。这里的 Softmax 分布在候选 ID 上，首个结果来自最后一次 Prefill。',
        focus: 'logits',
      },
      0.042,
      'Device',
      'sample',
    )
    this.output(1)
    if (separated && c.handoff === 'peer' && c.output > 1 && !this.handoff()) return
    while (s.generated.length < c.output) {
      const left = c.output - s.generated.length
      const verify = Math.min(left, c.draft + 1, c.budget)
      const count = Math.min(verify, c.accept + 1)
      this.queue(verify, true)
      if (!this.reserve(s.processed + verify)) return
      if (verify > 1)
        this.emit(
          {
            phase: 8,
            kind: 'draft',
            verification: { proposed: verify - 1, accepted: count - 1 },
            actor: 'Draft → Verifier',
            title: '并行验证候选序列',
            reason: `对 ${verify - 1} 个草稿位置做验证，接受 ${count - 1} 个，返回一个目标模型结果。`,
            effect: `只把 ${count} 个确认位置计入后续进度，其余推测结果丢弃。`,
            focus: 'forward',
          },
          0.044,
          'Device',
          'compute',
        )
      s.status = 'Decode'
      this.emit(
        {
          phase: 8,
          kind: 'decode',
          work: [s.processed, s.processed + count],
          actor: 'Model Runner',
          title: `追加位置 ${s.processed + 1}${count > 1 ? '–' + (s.processed + count) : ''}`,
          reason: `上一轮输出 ${s.generated.at(-1)} 进入前向。保留历史状态，为新位置写入 KV。`,
          effect: `确认写入 ${count} 个位置。${s.lastGrant.length ? '本轮跨越页边界。' : '本轮沿用已分配页。'}`,
          focus: 'forward',
        },
        forwardMs(c, p, verify, s.processed, true),
        'Device',
        'compute',
      )
      this.communicate(verify)
      s.processed += count
      s.ready = s.accounted = s.processed
      this.output(count)
    }
  }
  run(): RequestTrace {
    if (this.prepare() && this.prefill()) this.generate()
    const s = this.state
    const ok = s.generated.length === this.c.output
    const saveEnd = Math.max(0, ...this.writes.map((w) => w.end))
    if (ok) {
      s.status = 'FINISHED'
      this.emit({
        phase: 9,
        kind: 'finish',
        actor: 'Scheduler',
        title: '返回最后一个结果',
        reason: `客户端收到 ${s.generated.length} 个 token。最后一个结果不再作为下一次前向输入。`,
        effect:
          saveEnd > this.now ? '还有异步保存任务，不能立即归还相关页。' : '检查未完成的读写任务后归还引用。',
        focus: 'engine',
      })
    }
    if (saveEnd > this.now) {
      s.status = '延迟释放'
      this.emit(
        {
          phase: 9,
          kind: 'drain',
          actor: 'Worker · Store',
          title: '等待保存完成',
          reason: '客户端已收到最后一个结果。Worker 仍在等待本请求的保存任务结算，完成发送的回执还未到达。',
          effect: '按请求延迟释放。即使某页没有参与写回，调度器仍要等 finished_sending 再归还这组引用。',
          focus: 'transfer',
        },
        saveEnd - this.now,
        'Worker',
        'wait',
      )
    }
    const returned = this.pool.release(17)
    s.retired = returned.map((r) => r.id)
    s.lastGrant = []
    s.status = ok ? '已释放' : '终止并回收'
    this.emit({
      phase: 9,
      kind: 'release',
      returned,
      actor: 'KV Cache Manager',
      title: ok ? '归还物理页引用' : '终止并回收',
      reason: `R17 归还当前实例的 ${s.retired.length} 个页引用。已完成写回 ${this.writes.length} 个整块。`,
      effect:
        'R17 不再能按旧块表访问。归还引用不等于擦除数据，带有完整前缀键的空闲页可以再次命中，也可能被淘汰。',
      focus: 'pool',
    })
    const { events, tasks } = this
    // The same interval index drives the chart and the active-task inspector.
    for (const task of tasks) {
      let lo = 0,
        hi = events.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (events[mid].end <= task.start) lo = mid + 1
        else hi = mid
      }
      for (let i = lo; i < events.length && events[i].at < task.end; i++) events[i].tasks.push(task.id)
    }
    const total = (kind: TaskKind) =>
      tasks.reduce((sum, t) => (t.kind === kind ? sum + aggregateBytes(t) : sum), 0)
    return {
      scenario: this.c,
      plan: this.p,
      prefix: this.prefix,
      events,
      tasks,
      storageRead: total('read'),
      h2d: total('h2d'),
      input: this.tokens.slice(0, this.c.input.length),
      tokens: this.tokens,
      readouts: this.readouts,
      model: this.model,
      start: events[1].at,
      end: this.now,
      first: this.outputAt[0] ?? null,
      outputAt: this.outputAt,
      saveEnd,
      recomputed: this.recomputed,
    }
  }
}
export function runScenario(s: Scenario): RequestTrace {
  return new Execution(s).run()
}

function forwardMs(c: Scenario, p: ModelPlan, n: number, from: number, decode: boolean) {
  // Transparent teaching estimate: 32 layers, two-way TP is the reference.
  const work = (((((n * c.computeUs) / 1000) * p.layers) / 32) * 2) / c.tp
  // 40% of the reference work scales with the fraction of historical
  // keys actually visible. Exclude recurrent states and temporary rings.
  const fullAttention = from * n + (n * (n + 1)) / 2
  const localRows = Math.min(n, Math.max(0, c.window - from))
  const sliding = from * localRows + (localRows * (localRows + 1)) / 2 + (n - localRows) * c.window
  const fraction = c.model === 'mixed' ? (c.fa + (c.sw * sliding) / fullAttention) / p.layers : 1
  return 0.04 + work * (0.6 + (0.4 * fraction * c.sparse) / 100) + (decode ? 0.16 : 0)
}

export function eventAt(trace: RequestTrace, time: number) {
  let lo = 0,
    hi = trace.events.length - 1
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (trace.events[m].end <= time) lo = m + 1
    else hi = m
  }
  return trace.events[clamp(lo, 0, trace.events.length - 1)]
}
