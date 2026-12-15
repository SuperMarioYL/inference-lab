import { useMemo } from 'react'
import { attentionRow, inspectTarget, type Target } from '../flow/inspect'
import { forwardFor, involvesRank, type ExecutionEvent, type RequestTrace } from '../flow/trace'
import { pageKey } from '../flow/resources'
import { readSpan } from '../flow/access'
import type { Journey } from '../flow/useJourney'

/** Four layers read the same binding. The short tour is an alternate
 * sampling of the trace, never a second scheduler or a page number lookup. */
export function selection(trace: RequestTrace, event: ExecutionEvent, target: Target, preview = false) {
  const info = inspectTarget(trace, event, target)
  const forward = forwardFor(trace, event)
  const span = forward && readSpan(trace, forward, target)
  const queryHere = !!forward?.work && forward.work[0] <= target.query && target.query < forward.work[1]
  const candidate = !!span && queryHere && span.start <= target.query && target.query < span.end
  const row = info.scalar && candidate && !event.verification ? attentionRow(trace, target) : null
  const tasks = event.tasks.map((id) => trace.tasks[id])
  const routes = tasks.filter(
    (t) =>
      t.kind === 'send' ||
      t.kind === 'collective' ||
      t.kind === 'read' ||
      t.kind === 'write' ||
      t.kind === 'h2d',
  )
  const local = routes.filter((op) => involvesRank(op, target.rank))
  const readsHistory = !!row && !!span && !span.created && Number.isFinite(row.score)
  return {
    trace,
    event,
    target,
    inputCenter: target.token,
    info,
    preview,
    tasks,
    routes,
    local,
    row,
    candidate,
    queryHere,
    readsHistory,
  }
}
export type Selection = ReturnType<typeof selection>
export function useSelection(j: Journey) {
  const event = j.tracking.shot?.frame.event ?? j.event
  return useMemo(() => selection(j.trace, event, j.target, j.setup), [j.trace, event, j.target, j.setup])
}

/** Jump to the last prompt query only if it reads this page generation.
 * Failed batches, masked columns and reconstructed pages are excluded. */
export function consumerOfPage(s: Selection) {
  const { trace: r, event, target: t, info: i } = s
  if (!i.ref || !i.scalar || event.state.invalid.includes(i.ref.id)) return
  const wanted = r.input.length - 1
  for (const e of r.events) {
    if (!e.work || e.work[0] > wanted || e.work[1] <= wanted || e.verification) continue
    const active = readSpan(r, e, t)
    if (!active || active.created || active.end <= wanted || active.start > wanted) continue
    if (pageKey(active.binding, t.rank) !== i.location) continue
    // A failed Direct task may keep the allocation and overwrite its bytes
    // during recomputation. Allocation identity alone cannot bridge that gap.
    const first = Math.min(e.id, event.id),
      last = Math.max(e.id, event.id)
    if (
      r.events
        .slice(first, last + 1)
        .some(
          (step) =>
            step.state.invalid.includes(active.binding.id) &&
            step.state.pages.some((pg) => pg.block === i.block && pageKey(pg, t.rank) === i.location),
        )
    )
      continue
    if (!Number.isFinite(attentionRow(r, { ...t, query: wanted }).score)) continue
    return e
  }
}

export function transferAt(s: Selection, time: number) {
  const active = s.local.filter((op) => op.start <= time && time < op.end)
  const handoff = active.find((t) => t.kind === 'send')
  return (
    handoff ??
    active.find((t) => t.block === s.info.block && (t.layer === undefined || t.layer === s.target.layer)) ??
    active.find(
      (t) => t.kind === 'read' || t.kind === 'h2d' || t.kind === 'collective' || t.kind === 'send',
    ) ??
    active[0]
  )
}
export function blockStatus(s: Selection, time: number) {
  const { info: i, event: e, trace: r } = s
  if (s.preview) return r.prefix.sources[i.block] ?? 'compute'
  if (!i.ref || i.usable || e.state.invalid.includes(i.ref.id)) return i.state
  const writes = s.local.filter((op) => op.kind === 'h2d' && op.block === i.block)
  if (e.kind === 'wait' && writes.length && writes.every((op) => time >= op.end)) return '已拷入，待回执'
  if (e.work && e.work[0] <= s.target.token && e.work[1] > s.target.token) return '本轮写入'
  return i.state
}
