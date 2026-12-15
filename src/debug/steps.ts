import { headIndex } from '../flow/numerics'
import { readSpan } from '../flow/access'
import { type Target, initialTarget, normalizeTarget } from '../flow/inspect'
import { involvesRank, type Kind, type ExecutionEvent, type RequestTrace, type Task } from '../flow/trace'
import { isMoe } from '../flow/scenario'
import { pageKey } from '../flow/resources'

export const operations = {
  entry: '读入请求',
  queue: '分配计算量',
  lookup: '查找历史结果',
  allocate: '预留显存',
  dispatch: '下发搬运清单',
  wait: '等待数据',
  read: '读到主机内存',
  h2d: '复制到显存',
  receive: '检查加载结果',
  resume: '确认能用的范围',
  preempt: '让出物理页',
  layerLoad: '按层加载',
  overlap: '边算边读',
  prefill: '计算一批输入',
  decode: '处理上次输出',
  slot: '找到写入位置',
  embed: '查找输入向量',
  norm: '统一向量尺度',
  qkv: '产生查询与缓存',
  rope: '加入位置信息',
  store: '写入本层缓存',
  index: '筛选历史位置',
  score: '计算相关性',
  weight: '分配注意力',
  sum: '加权求和',
  project: '合并各头',
  residual: '加回输入',
  ffnNorm: '再次归一化',
  router: '选择专家',
  gate: '计算门控',
  activate: '筛选特征',
  down: '投影回八维',
  hidden: '得到层输出',
  collective: '合并设备结果',
  save: '写回完整块',
  sample: '计算候选分数',
  choose: '选出下一个词元',
  first: '返回首个结果',
  output: '返回新结果',
  handoff: '交接数据',
  draft: '验证草稿',
  encode: '编码媒体',
  finish: '完成请求',
  drain: '等候写回',
  release: '归还显存引用',
  reject: '请求终止',
} as const
export type Operation = keyof typeof operations
export type WalkStep = {
  op: Operation
  event: ExecutionEvent
  at: number
  until: number
  query?: number
  task?: Task
  /** Repeated rounds stay addressable, but autoplay groups their arithmetic. */
  brief?: boolean
}
export const phases = ['收到请求', '查找缓存', '分配与加载', '计算输入', '保存结果', '生成与回填', '回收资源']
export function phaseOf(step: WalkStep) {
  const e = step.event
  if (e.kind === 'save') return 4
  if (e.kind === 'reject') return 6
  if (e.phase >= 9) return 6
  if (e.phase >= 7 || e.state.engine === 'D' || (e.kind === 'handoff' && e.state.generated.length)) return 5
  if (e.kind === 'encode' || e.kind === 'handoff') return 0
  if (
    (e.kind === 'queue' || ((e.kind === 'allocate' || e.kind === 'preempt') && e.state.processed > 0)) &&
    e.state.round > 1
  )
    return 3
  if (e.phase === 6) return 3
  if (e.phase >= 4) return 2
  return e.phase === 3 ? 1 : 0
}
export function walkTarget(r: RequestTrace) {
  const base = initialTarget(r)
  // Follow the sixth new position in the mixed hit, with the original
  // history coordinate retained for cases about restoration and failure.
  const newStart = r.prefix.local + r.prefix.credit
  const token = [2, 5, 8, 9].includes(r.scenario.preset)
    ? base.token
    : Math.min(r.input.length - 1, newStart + Math.min(5, r.scenario.block - 1))
  return normalizeTarget(r, base, { token })
}
export function stepKey(s: WalkStep) {
  return s.task ? s.op + '-' + s.task.id : s.op
}
export function stepTitle(s: WalkStep) {
  const range = s.event.work
  if (range && (s.op === 'prefill' || s.op === 'decode'))
    return (
      (s.op === 'decode' ? '追加' : '计算') +
      ' #' +
      (range[0] + 1) +
      (range[1] > range[0] + 1 ? '–' + range[1] : '')
    )
  if (s.task?.block !== undefined) return 'B' + s.task.block + ' · ' + operations[s.op]
  if (s.op === 'collective') return s.event.tasks.length > 1 ? '跨卡通信' : operations[s.op]
  return operations[s.op]
}

// Every operation refers back to the actual execution event. Intra-layer
// arithmetic has presentation time, but does not invent device timestamps.
export function walkSteps(r: RequestTrace, target: Target): WalkStep[] {
  const steps: WalkStep[] = []
  const { scenario: c, plan: p } = r
  const selected = Math.floor(target.token / c.block)
  const seen = new Set<Kind>()
  const group = p.groups[target.group]
  for (const e of r.events) {
    if (e.kind === 'boot') continue
    const first = !seen.has(e.kind)
    seen.add(e.kind)
    const ops = e.tasks.map((id) => r.tasks[id])
    const brief = !first && ['queue', 'allocate', 'collective', 'save'].includes(e.kind)
    const layer = ops.find((task) => task.kind === 'compute' && task.layer === target.layer)
    const add = (op: Operation, at = e.at, until = e.end, task?: Task) => {
      steps.push({ op, event: e, at, until, task, brief })
    }
    if (e.kind === 'wait') {
      const copies = ops.filter(
        (t) => (t.kind === 'read' || t.kind === 'h2d') && involvesRank(t, target.rank),
      )
      if (!copies.length) add('wait')
      else {
        add('wait', e.at, copies[0].start)
        for (const op of copies) add(op.kind === 'read' ? 'read' : 'h2d', op.start, op.end, op)
      }
    } else if (e.work) {
      const [from, to] = e.work
      const created = target.token >= from && target.token < to
      const final = e.kind === 'prefill' && to === r.input.length
      const query = created ? target.token : to - 1
      const expand = created || final
      if (layer && layer.layer !== 0) {
        const prev = ops.find((t) => t.kind === 'compute' && t.layer === target.layer - 1)
        const io = ops.find(
          (t) =>
            t.kind === 'h2d' &&
            t.layer === target.layer &&
            involvesRank(t, target.rank) &&
            t.block === selected,
        )
        const overlap = prev?.start ?? e.at
        add('overlap', overlap, layer.start, io)
      }
      const at = layer?.start ?? e.at
      steps.push({
        op: e.kind === 'decode' ? 'decode' : 'prefill',
        event: e,
        at,
        until: at,
        query,
        brief: !first && !expand,
      })
      const chain: Operation[] = ['slot', 'embed', 'norm', 'qkv', 'rope', 'store']
      if (p.parts.some((part) => part.name === 'Indexer') || c.sparse < 100) chain.push('index')
      chain.push('score', 'weight', 'sum', 'project', 'residual', 'ffnNorm')
      if (isMoe(c.model)) chain.push('router')
      chain.push('gate', 'activate', 'down', 'hidden')
      // The last row predicts the first output even if selection lies earlier
      // in the same chunk. It must remain reachable as its own computation.
      const queries = final && query !== to - 1 ? [query, to - 1] : [query]
      if (group.kind !== 'State' && group.kind !== 'Ring' && c.model !== 'v4') {
        for (const q of queries)
          for (const op of chain) steps.push({ op, event: e, at, until: at, query: q, brief: !expand })
      }
    } else if (e.kind === 'sample') {
      add('sample', e.at, e.at)
      add('choose')
    } else add(e.kind)
  }
  return steps
}

export function stepIndex(steps: WalkStep[], e: ExecutionEvent, key: string, query: number) {
  const exact = steps.findIndex(
    (s) => s.event === e && stepKey(s) === key && (s.query === undefined || s.query === query),
  )
  if (exact >= 0) return exact
  const same = steps.findIndex((s) => s.event === e && stepKey(s) === key)
  return same >= 0
    ? same
    : Math.max(
        0,
        steps.findIndex((s) => s.event.id >= e.id),
      )
}

/** Ordinarily follow the selected position through a request. A direct link
 * between a physical write and a subsequent read also requires the same live
 * page incarnation. A cross-instance jump must go through handoff. */
export function nextRead(r: RequestTrace, current: WalkStep, t: Target, branch = 0) {
  const b = Math.floor(t.token / r.scenario.block)
  const bound = (e: ExecutionEvent) => e.state.pages.find((p) => p.block === b && p.group === t.group)
  const page = bound(current.event)
  for (const event of r.events.slice(current.event.id)) {
    const binding = bound(event)
    if (page && (!binding || pageKey(page, t.rank) !== pageKey(binding, t.rank))) return
    const span = readSpan(r, event, t)
    if (page && event.state.invalid.includes(page.id) && !span?.created) return
    if (!span) continue
    let query = span.start
    if (event === current.event) query = Math.max(query, (current.query ?? t.token) + 1)
    for (; query < span.end; query++) {
      if (r.scenario.sparse < 100) {
        const head = headIndex(r.plan, r.scenario, t.rank, t.head)
        const row = r.model.row({ ...t, head, query }, true, 1, branch)
        if (!Number.isFinite(row.score)) continue
      }
      return { event, query }
    }
  }
}

/** Resolve the origin of a selected attention column. The current query
 * may have written a different page, potentially on a different instance. */
export function cacheOrigin(r: RequestTrace, current: WalkStep, t: Target) {
  const block = Math.floor(t.token / r.scenario.block)
  const ref = (e: ExecutionEvent) => e.state.pages.find((p) => p.group === t.group && p.block === block)
  const page = ref(current.event)
  if (!page) return
  const address = pageKey(page, t.rank)
  for (let id = current.event.id; id >= 0; id--) {
    const event = r.events[id]
    const at = ref(event)
    if (!at || pageKey(at, t.rank) !== address) return
    if (event.work && t.token >= event.work[0] && t.token < event.work[1]) {
      const verb = event.state.failed ? '重算后写入' : '写入'
      return { event, op: 'store' as const, query: t.token, label: `#${t.token + 1} ${verb} P${page.id}` }
    }
    if (event.state.invalid.includes(page.id)) return
    if (event.kind === 'receive' && t.token < event.state.ready) {
      const verb = event.state.engine === 'D' ? '交接到' : '恢复到'
      return { event, op: event.kind, label: `#${t.token + 1} ${verb} P${page.id}` }
    }
    if (event.kind === 'lookup' && t.token < event.state.ready)
      return { event, op: event.kind, label: `#${t.token + 1} 复用 P${page.id}` }
    if (
      r.scenario.strategy === 'Layerwise' &&
      event.tasks.some((id) => {
        const task = r.tasks[id]
        return (
          task.kind === 'h2d' && task.layer === t.layer && task.block === block && involvesRank(task, t.rank)
        )
      })
    )
      return {
        event,
        op: t.layer === 0 ? ('layerLoad' as const) : ('overlap' as const),
        label: `#${t.token + 1} 加载 L${t.layer}`,
      }
  }
}

// One forward decision can contain several independent branches. For instance
// the residual consumes both the incoming embedding and the attention output.
// Between decisions use the scheduler's recorded dependencies instead.
const inputs: Partial<Record<Operation, Operation[]>> = {
  embed: [],
  norm: ['embed'],
  qkv: ['norm'],
  rope: ['qkv'],
  store: ['slot', 'qkv', 'rope'],
  index: ['store'],
  score: ['rope', 'index'],
  weight: ['score'],
  sum: ['weight'],
  project: ['sum'],
  residual: ['embed', 'project'],
  ffnNorm: ['residual'],
  router: ['ffnNorm'],
  gate: ['ffnNorm', 'router'],
  activate: ['gate'],
  down: ['activate'],
  hidden: ['residual', 'down'],
  choose: ['sample'],
}
export function parents(steps: WalkStep[], index: number) {
  const current = steps[index]
  const local = inputs[current.op]
  if (local?.length)
    return local.flatMap((op) => {
      const i = steps.findLastIndex(
        (x, i) => i < index && x.op === op && x.event === current.event && x.query === current.query,
      )
      return i < 0 ? [] : [i]
    })
  if (current.op === 'sample') {
    const i = steps.findLastIndex((x, i) => i < index && x.op === 'hidden')
    if (i >= 0) return [i]
  }
  if (current.event.work && current.op !== 'decode' && current.op !== 'prefill')
    return [steps.findIndex((x) => x.event === current.event && x.op === current.event.kind)].filter(
      (i) => i >= 0,
    )
  return current.event.dependsOn
    .map((id) => steps.findLastIndex((x) => x.event.id === id))
    .filter((i) => i >= 0)
}
