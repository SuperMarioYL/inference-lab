import { bf16Value, bytes, seq } from '../atlas/address'
import { attentionRow, inspectTarget, type Target } from './inspect'
import { readSpan, progress } from './access'
import { eventAt, forwardFor, involvesRank, type RequestTrace, type Task } from './trace'
import { pageKey } from './resources'

/** One Direct object, one allocation generation, one actual consumer.
 * Never synthesize a transfer for a local page, or consumption after a failed receipt. */
export function findCopy(trace: RequestTrace, t: Target) {
  const { scenario: c } = trace
  if (c.strategy !== 'Direct' || c.model !== 'gqa') return
  const block = Math.floor(t.token / c.block)
  if (!['DRAM', 'SSD'].includes(trace.prefix.sources[block])) return
  const wait = trace.events.find((e) => e.kind === 'wait' && e.state.transferring.includes(block))
  if (!wait) return
  const receipt = trace.events.find(
    (e) => e.kind === 'receive' && e.id > wait.id && e.state.engine === wait.state.engine,
  )
  const binding = wait.state.pages.find((pg) => pg.block === block && pg.group === t.group)
  const ops = wait.tasks
    .map((id) => trace.tasks[id])
    .filter((op) => op.block === block && involvesRank(op, t.rank))
  const copy = ops.find((op) => op.kind === 'h2d')
  const read = ops.find((op) => op.kind === 'read')
  if (!binding || !receipt || !copy || !copy.bytes) return
  const identity = pageKey(binding, t.rank)
  const invalid = receipt.state.invalid.includes(binding.id)
  if (!invalid && receipt.state.ready <= t.token) return
  const valid = !invalid
  const consumer = valid
    ? trace.events.find((e) => {
        if (e.id <= receipt.id || !e.work || t.query < e.work[0] || t.query >= e.work[1]) return false
        const span = readSpan(trace, e, t)
        return (
          span &&
          !span.created &&
          span.start <= t.query &&
          t.query < span.end &&
          pageKey(span.binding, t.rank) === identity
        )
      })
    : undefined
  if (valid && !consumer) return
  return { wait, receipt, copy, read, consumer, identity, binding, first: read ? -1 : 0 }
}

type Copy = NonNullable<ReturnType<typeof findCopy>>
export function buildFollow(trace: RequestTrace, t: Target, transfer: Copy) {
  const { wait, copy, read, consumer, binding } = transfer
  const k = inspectTarget(trace, wait, { ...t, part: 0 })
  const v = inspectTarget(trace, wait, { ...t, part: 1 })
  if (!k.geometry || !v.geometry) return
  const row = consumer ? attentionRow(trace, t) : null
  const values = seq(v.kind.width).map((dim) => bf16Value(v.readWord({ ...v.spec, dim })))
  const active = row && Number.isFinite(row.score)
  const page = 'P' + binding.id
  const block = 'B' + binding.block
  const q = 'Q' + (t.query + 1)
  const key = 'K' + (t.token + 1)
  const value = 'V' + (t.token + 1)
  const transfers = wait.tasks
    .map((id) => trace.tasks[id])
    .filter((op) => op.block !== undefined && involvesRank(op, t.rank))
  const neighbors = wait.state.pages
    .filter((pg) => pg.group === t.group && pg.id !== binding.id)
    .slice(0, 2)
  const stops = [
    ...(read ? [{ at: -1, name: '后端' }] : []),
    { at: 0, name: 'DRAM' },
    { at: 1, name: 'H2D' },
    { at: 2, name: page },
    { at: 3, name: consumer ? '回执' : '失效' },
    ...(consumer
      ? [
          { at: 4, name: 'L' + t.layer },
          { at: 5, name: 'H' + t.head },
          { at: 6, name: 'Q · K' },
          { at: 7, name: '权重' },
          { at: 8, name: '输出' },
        ]
      : []),
  ]
  return {
    ...transfer,
    trace,
    target: t,
    block,
    page,
    key,
    value,
    q,
    k,
    v,
    kg: k.geometry,
    vg: v.geometry,
    row,
    values,
    active,
    transfers,
    neighbors,
    stops,
    last: stops.at(-1)!.at,
    bytes: bytes(copy.bytes!),
  }
}
export type FollowPlan = NonNullable<ReturnType<typeof buildFollow>>

/** Interpolate only between real operation times. The last close-ups
 * explain one forward event and must not invent kernel timestamps. */
function traceTime(plan: FollowPlan, u: number) {
  const { read, copy, receipt, consumer } = plan
  if (u < 0 && read) return read.start + (copy.start - read.start) * (1 + u)
  if (u < 2) return copy.start + ((copy.end - copy.start) * u) / 2
  if (u < 3) return copy.end + (receipt.at - copy.end) * (u - 2)
  if (!consumer) return receipt.at
  if (u < 5) return receipt.at + ((consumer.at - receipt.at) * (u - 3)) / 2
  return consumer.at
}

function copyState(plan: FollowPlan, time: number) {
  if (time < plan.copy.start) return 'host'
  if (time < plan.copy.end) return 'copying'
  if (time < plan.receipt.at) return 'waiting'
  if (!plan.consumer) return 'invalid'
  return time < plan.consumer.at ? 'ready' : 'using'
}

export function sampleFollow(plan: FollowPlan, cursor: number) {
  const { trace, copy, read, wait, receipt } = plan
  const u = Math.max(plan.first, Math.min(plan.last, cursor))
  const time = traceTime(plan, u)
  const event = eventAt(trace, time)
  const acknowledged = time >= receipt.at
  const status = copyState(plan, time)
  const leg = event === wait ? plan.transfers.find((op) => op.start <= time && op.end > time) : undefined
  const forward = forwardFor(trace, event)
  const reading = forward ? readSpan(trace, forward, plan.target) : undefined
  return {
    u,
    time,
    event,
    status,
    acknowledged,
    leg,
    reading,
    load: progress(copy, time),
    read: read ? progress(read, time) : 1,
    step: Math.round(u),
  }
}
export type FollowFrame = ReturnType<typeof sampleFollow>

export function legName(op: Task) {
  return `B${op.block}　${op.source} → ${op.target}`
}
