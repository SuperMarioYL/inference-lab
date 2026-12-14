import { bytes } from '../atlas/address'
import { involvesRank, type ExecutionEvent, type RequestTrace } from './trace'

export const layers = ['model', 'execution', 'data', 'hardware'] as const
export type WorldLayer = (typeof layers)[number]
export const layerNames = { model: '模型', execution: '执行', data: '数据', hardware: '硬件' } as const
export type Lens = WorldLayer | 'groups' | 'overview' | 'side' | 'tensor' | 'attention' | 'chip' | 'network'
export type StopKind =
  | ExecutionEvent['kind']
  | 'copy'
  | 'arrival'
  | 'overlap'
  | 'segment'
  | 'heads'
  | 'product'
  | 'weight'
  | 'sum'
  | 'groups'
  | 'communication'
export type Cue = {
  event: ExecutionEvent
  fraction: number
  kind: StopKind
  lens: Lens
  action: string
  task?: number
  /** Presentation seconds, independent of the trace's estimated ms. */
  at: number
}
export type TourPlan = { stops: Cue[]; duration: number; highlight?: { at: number; name: string } }

// Resolve from real events, so counterfactuals don't advertise absent steps.
function highlightFor(stops: Cue[], trace: RequestTrace) {
  const items: [StopKind, string][] = [
    ['save', '看首块写回'],
    ['lookup', '看复用范围'],
    ['arrival', '看回执'],
    ['preempt', '看谁被抢占'],
    ['groups', '对比分组'],
    ['communication', '看专家通信'],
    ['handoff', '看跨机交接'],
    ['overlap', '看计算重叠'],
    ['resume', '看故障回滚'],
    ['draft', '看候选验证'],
  ]
  const [kind, label] = items[trace.scenario.preset - 1]
  const cue = stops.find(
    (s) =>
      s.kind === kind &&
      (kind !== 'resume' || s.event.state.failed) &&
      (kind !== 'communication' || (s.task !== undefined && trace.tasks[s.task].collective === 'EP')),
  )
  if (!cue) return
  if (kind === 'arrival') {
    const op = trace.tasks[cue.task!]
    const id = cue.event.state.pages.find((p) => p.block === op.block)?.id
    if (id === undefined) return
    return { at: cue.at, name: '直达等待现场' }
  }
  return { at: cue.at, name: label }
}

export const questions = [
  '第一份 KV 从哪里来？',
  '重放相同输入，为什么还要计算？',
  '命中了 384 个 token，为什么还在等？',
  '显存不够，谁先让出物理页？',
  '五层 Attention，为什么分成三组？',
  '四张卡，合并的到底是什么？',
  '首个 token 之后，谁接手 R17？',
  '能边读下一层，边计算这一层吗？',
  '加载结束，为什么要重算？',
  '从一张图到一次生成，要经过几次交接？',
]

const direction: Record<ExecutionEvent['kind'], [Lens, string]> = {
  boot: ['overview', '检查模型'],
  entry: ['overview', '查看输入'],
  encode: ['model', '检查编码结果'],
  queue: ['execution', '查看调度预算'],
  lookup: ['data', '匹配前缀'],
  allocate: ['data', '查看物理页'],
  dispatch: ['execution', '检查传输任务'],
  wait: ['hardware', '查看加载路径'],
  receive: ['side', '检查回执'],
  resume: ['execution', '回到调度器'],
  preempt: ['execution', '定位被抢占的请求'],
  layerLoad: ['hardware', '等待第一层'],
  prefill: ['model', '展开本轮前向'],
  collective: ['network', '查看跨卡通信'],
  save: ['hardware', '跟踪写回'],
  sample: ['model', '查看候选'],
  first: ['side', '接收首个输出'],
  handoff: ['network', '追踪跨实例交接'],
  decode: ['model', '追加一个位置'],
  draft: ['model', '验证草稿'],
  output: ['execution', '接收下一次输出'],
  finish: ['side', '查看剩余任务'],
  drain: ['hardware', '等待异步写回'],
  release: ['overview', '检查页引用'],
  reject: ['side', '查看停止原因'],
}

export function buildTour(trace: RequestTrace, token: number, rank: number): TourPlan {
  const { scenario: c, events, tasks } = trace
  const block = Math.floor(token / c.block)
  const stops: Cue[] = []
  const seen = new Set<StopKind>()
  let at = 0
  // Long or tiny-chunk custom prompts still play every event. Combine
  // recurring rounds into chapters without discarding intermediate states.
  for (const e of events.slice(1)) {
    const [lens, action] = direction[e.kind]
    const first = !seen.has(e.kind)
    const finalPrompt = e.kind === 'prefill' && e.work?.[1] === trace.input.length && e.state.engine !== 'D'
    const important =
      first ||
      finalPrompt ||
      ['preempt', 'handoff', 'receive', 'release', 'reject', 'finish', 'draft', 'drain'].includes(e.kind)
    if (!important && events.length > 70 && e.id % Math.ceil(events.length / 28) !== 0) continue
    function add(kind: StopKind, camera: Lens, label: string, weight: number, time = e.at, task?: number) {
      const fraction = Math.min(0.9999999, Math.max(0, (time - e.at) / (e.end - e.at || 1)))
      stops.push({ event: e, fraction, kind, lens: camera, action: label, task, at })
      at += weight
      seen.add(kind)
    }
    const current = e.tasks.map((id) => tasks[id])
    const brief = !important && ['queue', 'collective', 'allocate'].includes(e.kind)
    const angle =
      e.kind === 'prefill' && c.preset === 1 && first
        ? 'side'
        : e.kind === 'allocate' && c.preset === 4
          ? 'side'
          : e.kind === 'collective' && !first && c.preset !== 6
            ? 'model'
            : e.kind === 'queue' && !first && e.phase === 8
              ? 'side'
              : lens
    add(e.kind, angle, action, important ? 4.9 : brief ? 1.15 : 2.6)
    if (e.kind === 'allocate' && !seen.has('groups') && (c.model === 'full' || c.model === 'mixed')) {
      add('groups', 'groups', '展开 Layout Group', 7)
    }
    if (e.kind === 'wait') {
      const copies = current.filter((t) => t.kind === 'h2d' && involvesRank(t, rank))
      const copy = copies.find((t) => t.block === block) ?? copies[0]
      if (copy) {
        add('copy', 'chip', `追踪 B${copy.block} 的拷贝`, 4.2, copy.start, copy.id)
        if (copy.end < e.end - 1e-8) add('arrival', 'side', '检查就绪条件', 7.5, copy.end, copy.id)
      }
    }
    if (e.kind === 'prefill') {
      const compute = current.find((t) => t.layer !== undefined && t.kind === 'compute')
      const parallel =
        compute &&
        current.find(
          (io) =>
            io.layer === compute.layer! + 1 &&
            involvesRank(io, rank % c.tp) &&
            (io.kind === 'read' || io.kind === 'h2d') &&
            io.start < compute.end &&
            io.end > compute.start,
        )
      if (compute && parallel && !seen.has('overlap')) {
        const middle = (Math.max(compute.start, parallel.start) + Math.min(compute.end, parallel.end)) / 2
        add('overlap', 'side', '对齐读取与计算', 7, middle, compute.id)
      }
      if (finalPrompt && !['v4'].includes(c.model)) {
        // Both explanations refer to the same forward span, not new GPU tasks.
        const t = parallel ? e.at + (e.end - e.at) * 0.95 : e.at
        add('segment', 'tensor', '沿块表找到张量', 4.6, t)
        if (c.model === 'gqa') {
          add('heads', 'tensor', '定位 K 和 V', 3.5, t)
          add('product', 'attention', '让查询读取 K', 3.8, t)
        }
        add('weight', 'attention', '查看注意力权重', 4.8, t)
        if (c.model === 'gqa') add('sum', 'attention', '计算输出贡献', 3.8, t)
      }
    }
    if (e.kind === 'collective' && first) {
      for (const op of current.filter((t) => t.kind === 'collective' && t.start > e.at + 1e-8)) {
        add('communication', 'network', `跟踪 ${op.name}`, 4.7, op.start, op.id)
      }
    }
  }
  const duration = Math.round(Math.max(12, Math.min(176, at * (at > 70 ? 1.14 : 1.06))))
  for (const stop of stops) stop.at = Math.round(((stop.at * duration) / at) * 1000) / 1000
  return { stops, duration, highlight: highlightFor(stops, trace) }
}

export function cueIndex(plan: TourPlan, seconds: number) {
  return Math.max(
    0,
    plan.stops.findLastIndex((c) => c.at <= seconds + 1e-7),
  )
}

// Consecutive cues may describe one frozen event (the Q/K expansion),
// or one cue may span many repeated scheduler decisions. Both directions
// use the same piecewise map, including the pause for reading a caption.
function interval(cue: Cue, next?: Cue) {
  const hold = cue.kind === 'arrival' || cue.kind === 'overlap' ? 0.53 : 0
  const span = next ? next.event.id - cue.event.id + next.fraction - cue.fraction : 1 - cue.fraction
  return { hold, span }
}

export function secondFor(plan: TourPlan, step: number, fraction: number) {
  const i = Math.max(
    0,
    plan.stops.findLastIndex((s) => s.event.id < step || (s.event.id === step && s.fraction <= fraction)),
  )
  const start = plan.stops[i],
    next = plan.stops[i + 1]
  const { span, hold } = interval(start, next)
  const offset = step - start.event.id + fraction - start.fraction
  if (offset <= 0 || !span) return start.at
  const portion = hold + (1 - hold) * Math.min(1, offset / span)
  return start.at + ((next?.at ?? plan.duration) - start.at) * portion
}

/** Sample the teaching clock. Hold a decision before advancing a transfer.
 * The final sample of the presentation always shows the terminal snapshot. */
export function sampleTour(plan: TourPlan, seconds: number, trace: RequestTrace) {
  const i = cueIndex(plan, seconds)
  const cue = plan.stops[i],
    next = plan.stops[i + 1]
  const portion = Math.min(1, Math.max(0, (seconds - cue.at) / ((next?.at ?? plan.duration) - cue.at)))
  const { span, hold } = interval(cue, next)
  const delta = cue.fraction + span * Math.max(0, (portion - hold) / (1 - hold))
  const skipped = Math.min(trace.events.length - 1 - cue.event.id, Math.floor(delta))
  const event = trace.events[cue.event.id + skipped]
  const fraction = delta - skipped
  return { event, fraction: Math.min(0.9999999, Math.max(0, fraction)), cue, index: i, portion }
}

/** Keyframes inside a single forward decision. Holding the simulation
 * time prevents a visual expansion from being read as a kernel measurement. */
export function closeupPhase(cue: Cue, portion: number) {
  const index = ['segment', 'heads', 'product', 'weight', 'sum'].indexOf(cue.kind)
  if (index < 0) return
  return Math.min(8, index + 4 + Math.max(0, portion - 0.26) / 0.74)
}

export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

export function loadCaption(trace: RequestTrace, cue: Cue) {
  const op = cue.task === undefined ? null : trace.tasks[cue.task]
  if (!op) return ''
  const from =
    trace.prefix.sources[op.block!] === 'DRAM'
      ? '命中主机缓存，无需从后端读这个块。'
      : '后端先交付给主机，再拷入设备。'
  return `B${op.block} 每个 Rank 传 ${bytes(op.bytes ?? 0)}。${from}`
}
