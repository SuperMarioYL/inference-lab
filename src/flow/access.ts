import type { Inspect, Target } from './inspect'
import {
  trackedPositions,
  forwardFor,
  involvesRank,
  ms,
  type ExecutionEvent,
  type RequestTrace,
  type Task,
} from './trace'
import type { PageRef } from './resources'

export function spanName(from: number, to: number) {
  return from + 1 === to ? String(to) : from + 1 + '–' + to
}

/** A key is visible to query i iff j <= i and (in a window) i < j+W.
 * Ranges are zero-based and half-open. For sparse attention this is a
 * candidate set, not proof that a particular column was retained. */
export function readSpan(r: RequestTrace, e: ExecutionEvent, t: Target) {
  const work = e.work
  if (!work) return
  const g = r.plan.groups[t.group]
  if (g.kind !== 'FA' && g.kind !== 'SWA') return
  const [from, to] = work
  const start = Math.max(from, t.token)
  const end = g.kind === 'SWA' ? Math.min(t.token + g.window, to) : to
  const created = t.token >= from && t.token < to
  const b = Math.floor(t.token / r.scenario.block)
  const binding = e.state.pages.find((p) => p.group === t.group && p.block === b)
  if (!binding || (!created && e.state.invalid.includes(binding.id))) return
  if (start >= end && !created) return
  return { from, to, start, end, created, binding, candidates: Math.max(0, end - start) }
}

/** Count logical query rows at this layer. Chunk length is not a count
 * of DRAM transactions or kernel invocations. */
export function queryUses(r: RequestTrace, t: Target) {
  let prefill = 0,
    decode = 0,
    rounds = 0,
    first = -1,
    last = -1
  for (const e of r.events) {
    const range = readSpan(r, e, t)
    if (!range?.candidates) continue
    if (first === -1) first = range.start
    last = range.end - 1
    rounds++
    if (e.kind === 'decode') decode += range.candidates
    else prefill += range.candidates
  }
  return { prefill, decode, rounds, first, last }
}

export function writesFor(r: RequestTrace, e: ExecutionEvent, group: number) {
  const work = forwardFor(r, e)?.work
  if (!work) return []
  const size = r.scenario.block
  const pages: { ref: PageRef; from: number; to: number }[] = []
  for (const ref of e.state.pages) {
    if (ref.group !== group) continue
    const from = Math.max(0, work[0] - ref.block * size)
    const to = Math.min(size, work[1] - ref.block * size)
    if (from < to) pages.push({ ref, from, to })
  }
  return pages
}

export function blockTransfers(r: RequestTrace, e: ExecutionEvent, t: Target) {
  const layer = e.kind === 'layerLoad' ? 0 : t.layer
  const rank = e.kind === 'layerLoad' ? t.rank % r.scenario.tp : t.rank
  const active = e.tasks
    .map((id) => r.tasks[id])
    .filter(
      (op) =>
        op.block !== undefined && (op.layer === undefined || op.layer === layer) && involvesRank(op, rank),
    )
  // A save comprises two linked intervals and may span many later events.
  // Keep both legs visible while either one intersects this decision.
  const ids = new Set(active.map((op) => op.id))
  for (const op of active) {
    if (op.kind === 'write' && op.peer !== undefined && !ids.has(op.peer)) {
      ids.add(op.peer)
      active.push(r.tasks[op.peer])
    }
  }
  return active
}

export function progress(op: Task, time: number) {
  return Math.min(1, Math.max(0, (time - op.start) / (op.end - op.start)))
}

// Direct has one batched connector receipt per worker. Even a completed
// H2D for a particular page must not advance the usable prefix on its own.
export function transferStatus(tasks: Task[], time: number) {
  const read = tasks.find((op) => op.kind === 'read')
  const copy = tasks.find((op) => op.kind === 'h2d')
  if (!copy) return
  if (read && time < read.end)
    return time < read.start ? '待后端读取' : '后端 → 主机 ' + Math.floor(progress(read, time) * 100) + '%'
  if (time < copy.start) return '主机就绪，等待复制'
  if (time < copy.end) return 'H2D ' + Math.floor(progress(copy, time) * 100) + '%'
  return '已拷入，待整批回执'
}

function pageName(ref?: PageRef) {
  return ref ? 'P' + ref.id : '无映射'
}

/** Human-readable state of the selected object, independently of which
 * component is currently on camera. Never treats a projected address as data. */
export function positionStatus(
  r: RequestTrace,
  e: ExecutionEvent,
  t: Target,
  i: Inspect,
  ops: Task[],
  time: number,
) {
  const s = e.state
  const { block, ref, returned, scalar } = i
  const source = i.source
  const name = pageName(ref)
  const covering = forwardFor(r, e)
  const a = covering && readSpan(r, covering, t)
  if (e.kind === 'boot') return '启动规划 · 尚未接收 R17'
  if (e.kind === 'release') return returned ? `P${returned.id} 引用已归还` : '当前无映射'
  if (!scalar) return i.group.kind === 'State' ? '状态快照 · ' + i.state : '专用页 · ' + i.state
  if (e.kind === 'entry' || (e.kind === 'queue' && s.round === 1))
    return '输入 ID ' + r.input[t.token] + ' · 尚未查找'
  if (s.invalid.includes(ref?.id ?? -1) && !a?.created)
    return name + ' 无效 · ' + (r.scenario.fault === 'abort' ? '终止' : '待重算')
  if (e.kind === 'lookup' && !i.usable)
    return source === '本地计算' ? '未命中 · 本地计算' : source + ' 命中 · 待分配'
  if (e.kind === 'wait' && s.transferring.includes(block)) {
    return (
      transferStatus(
        ops.filter((op) => op.block === block),
        time,
      ) ?? i.state
    )
  }
  if (e.kind === 'dispatch' && s.transferring.includes(block)) return '地址已绑定 · 尚未搬运'
  if (e.kind === 'receive' && i.usable) return '回执通过 · KV 已就绪'
  if (e.kind === 'resume' && i.usable) return '就绪 · 纳入连续前缀'
  if (a && e.work) {
    if (a.created) return s.failed ? '本轮重建 K/V' : '本轮写入 K/V'
    return `Q${spanName(a.start, a.end)} ${r.scenario.sparse < 100 ? '可见' : '读取'}`
  }
  if (a && e.kind === 'collective') return a.created ? '新 KV 留在本地' : '保留历史 KV · 归约激活'
  if (!ref || !i.usable) return i.state
  if (e.kind === 'save' || e.kind === 'drain' || e.kind === 'finish') {
    return ops.some((op) => op.kind === 'write' && op.block === block && op.end > time)
      ? '等待写回完成'
      : '仍持有 · 无本页写回'
  }
  if (e.kind === 'first' || e.kind === 'output')
    return s.generated.length === r.scenario.output ? '读取结束 · 等待回收' : '下一轮继续保留'
  if (e.kind === 'sample') return '末行前向完成 · 保留 KV'
  return 'HBM · ' + (s.failed && source === '失败后重算' ? '已重算' : i.state)
}

export function projectedQuery(r: RequestTrace, e: ExecutionEvent, t: Target) {
  const forward = forwardFor(r, e)
  if (!forward?.work) return false
  return t.query >= forward.work[0] && t.query < forward.work[1] && t.query < trackedPositions(r, e)
}

export function saveState(ops: Task[], time: number) {
  const tasks = ops.filter((op) => op.kind === 'write' && op.start <= time && op.end > time)
  if (!tasks.length) return
  const first = tasks[0]
  const writing = first.source === 'HBM'
  const label = tasks.length > 1 ? tasks.length + ' 个块' : 'B' + first.block
  const partner = ops.find((op) => op.id === first.peer)
  const start = Math.min(first.start, partner?.start ?? first.start),
    end = Math.max(first.end, partner?.end ?? first.end)
  const overall = (time - start) / (end - start)
  return {
    op: first,
    label,
    writing,
    overall,
    progress: progress(first, time),
    summary: `${label} · ${writing ? 'D2H' : '写入 ' + first.target} · 余 ${ms(first.end - time)}`,
  }
}

/** Align inside a decision, not just at its first instant. Bandwidth can
 * change individual task lengths independently of the event duration. */
export function alignProgress(
  source: RequestTrace,
  at: ExecutionEvent,
  fraction: number,
  other: RequestTrace,
  destination: ExecutionEvent,
) {
  if (!fraction || at.kind !== destination.kind) return { fraction: 0 }
  if (at.kind !== 'wait' && at.kind !== 'handoff' && at.kind !== 'prefill') return { fraction }
  const now = at.at + fraction * (at.end - at.at)
  const task = at.tasks
    .map((id) => source.tasks[id])
    .find((t) => t.block !== undefined && t.kind !== 'write' && t.start <= now && now < t.end)
  if (!task) return { fraction }
  const firstToken = task.block! * source.scenario.block
  const match = destination.tasks
    .map((id) => other.tasks[id])
    .find(
      (op) =>
        op.kind === task.kind &&
        op.block === Math.floor(firstToken / other.scenario.block) &&
        op.layer === task.layer,
    )
  if (!match) return { fraction: 0, skipped: task.name }
  const time = match.start + (match.end - match.start) * progress(task, now)
  return {
    fraction: Math.max(0, Math.min(0.999999, (time - destination.at) / (destination.end - destination.at))),
  }
}
