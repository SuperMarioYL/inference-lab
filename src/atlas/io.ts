import { GiB, seq, type Trace } from './address'

export type Slot = 'cold' | 'ready' | 'joining'
export type Api = 'aio' | 'psync'
export type Fault = 'none' | 'short' | 'again' | 'notFound' | 'timeout'
export type IoSetup = {
  objects: number
  ready: number
  joining: number
  engine: Api
  fault: Fault
  retry: boolean
  depth: number
  service: number
  bandwidth: number
}
export const baselineIO: IoSetup = {
  objects: 1,
  ready: 0,
  joining: 0,
  engine: 'aio',
  fault: 'none',
  retry: false,
  depth: 8,
  service: 120,
  bandwidth: 12,
}
export function slots(n: number, ready: number, joining: number) {
  const hot = Math.floor((ready * n) / 100)
  const followers = Math.floor((joining * (n - hot)) / 100)
  const cold = n - hot - followers
  return { hot, followers, cold }
}
export function slotAt(i: number, counts: ReturnType<typeof slots>): Slot {
  if (i < counts.hot) return 'ready'
  if (i < counts.hot + counts.followers) return 'joining'
  return 'cold'
}
/** One stream, one worker, uncompressed Cache|Posix. Count only this caller's
 * first backend attempt per owned shard; do not infer NVMe commands. */
export function ioPlan(a: Trace, io: IoSetup) {
  const { objects, engine } = io
  const n = a.shardCount * objects
  const counts = slots(n, io.ready, io.joining)
  const { followers, cold } = counts
  // Assign states in object order, then submit by layer. In Layerwise a
  // later key at layer 0 can be submitted before an earlier key at layer 1.
  const plan = seq(n).map((i) => {
    const key = i % objects,
      shard = Math.floor(i / objects)
    const state = slotAt(key * a.shardCount + shard, counts)
    return { key, shard, state, offset: a.shardSize * shard }
  })
  const firstCold = plan.find((row) => row.state === 'cold')
  const affected = cold ? io.fault : 'none'
  const short = affected === 'short'
  const timeout = affected === 'timeout'
  const missing = affected === 'notFound'
  const again = affected === 'again' && engine === 'aio'
  // One injected fault on the first owned shard. Queue timeout occurs before
  // data I/O, ENOENT is terminal, a short read can try a different backend.
  const retries = (short || timeout) && io.retry ? 1 : 0
  const failed = missing || ((short || timeout) && !retries)
  const accepted = cold + retries - Number(missing || timeout)
  const attempts = accepted + Number(again)
  const success = accepted - Number(short)
  const physical = (accepted - (short ? 0.5 : 0)) * a.shardSize
  const effective = success * a.shardSize
  // The cold tail is key-major. A layer can have one outstanding shard per cold object.
  const layerDepth = Math.min(io.depth, Math.ceil(cold / a.shardCount))
  const serviceMs = io.service / 1000
  const bwLimit = io.bandwidth * GiB
  const bytesPerSecond = Math.min(bwLimit, (layerDepth * a.shardSize * 1000) / serviceMs)
  const needed = Math.ceil((bwLimit * serviceMs) / (1000 * a.shardSize))
  const idealMs = cold ? ((cold * a.shardSize) / bytesPerSecond) * 1000 : 0
  return {
    n,
    plan,
    firstCold,
    ...counts,
    attempts,
    accepted,
    success,
    again,
    short,
    missing,
    timeout,
    failed,
    retries,
    physical,
    effective,
    wait: followers + cold,
    descriptors: objects * a.realSegments,
    devices: objects * a.payload,
    submitted: cold * a.shardSize,
    backendAttempts: cold + retries,
    layerDepth,
    needed,
    rate: bytesPerSecond / GiB,
    idealMs,
    objects,
  }
}

/** Normal path without fault injection. The order is the teaching batch's
 * dispatch order, not device completion order or a real BlockId. */
export function readPlanCsv(a: Trace, r: ReturnType<typeof ioPlan>) {
  const header =
    'key_index,shard_index,mode,slot_state,file_offset_B,shard_B,payload_B,segments,backend_request_B'
  const records = r.plan.map((row) =>
    [
      row.key,
      row.shard,
      a.s.mode,
      row.state,
      row.offset,
      a.shardSize,
      a.logicalShard,
      a.realSegments / a.shardCount,
      row.state === 'cold' ? a.shardSize : 0,
    ].join(','),
  )
  return [header, ...records].join('\n') + '\n'
}

/** File publication requires every distinct shard of the same inode and
 * another check of the current temporary inode when the commit runs. */
export function publication(
  n: number,
  order: 'forward' | 'reverse' | 'lastFirst',
  completed: number,
  missing: number,
  stale: boolean,
  replaced: boolean,
) {
  const ids = seq(n)
  if (order === 'reverse') ids.reverse()
  if (order === 'lastFirst') ids.unshift(ids.pop()!)
  const done = new Set(ids.slice(0, completed).filter((i) => i !== missing))
  const complete = done.size === n
  const second = new Set<number>()
  if (stale && missing >= 0) second.add(missing)
  const visible = complete && !replaced
  return { done, complete, second, visible, ids }
}

export type TimelineEvent = {
  kind: 'read' | 'issue' | 'compute' | 'wait'
  layer: number
  start: number
  end: number
}
export const submissionCost = 0.08
/** A batch trace starts at the first submit, including issue costs on the
 * host's critical path. All timings in ms. One-layer lookahead only. */
export function scheduleIO(
  total: number,
  layers: number,
  compute: number,
  factor: number,
  which: number,
  whole = false,
) {
  const events: TimelineEvent[] = []
  function add(kind: TimelineEvent['kind'], layer: number, start: number, duration: number) {
    if (duration > 1e-10) events.push({ kind, layer, start, end: start + duration })
  }
  const issue = submissionCost
  if (whole) {
    add('issue', -1, 0, issue)
    add('read', -1, issue, total)
    add('wait', -1, issue, total)
    for (let i = 0; i < layers; i++) add('compute', i, issue + total + compute * i, compute)
    return { events, wait: total, end: issue + total + compute * layers, cpu: issue, observed: null }
  }
  const regular = layers === 1 ? 1 : (layers - factor) / (layers - 1)
  let t = 0,
    wait = 0,
    observed = 0
  for (let layer = 0; layer < layers; layer++) {
    const service = (total / layers) * (layer === which ? factor : regular)
    add('issue', layer, t, issue)
    t += issue
    add('read', layer, t, service)
    const previous = layer === 0 ? 0 : compute
    if (layer > 0) add('compute', layer - 1, t, compute)
    const exposed = Math.max(0, service - previous)
    add('wait', layer, t + previous, exposed)
    wait += exposed
    observed += issue + previous + exposed
    t += previous + exposed
  }
  add('compute', layers - 1, t, compute)
  return { events, wait, end: t + compute, cpu: layers * issue, observed }
}

export type Placement = 'hbm' | 'host' | 'storage' | 'miss'

// Single-request, serial Direct model for the cost comparison. Failure here
// means the transfer ran but the result was rejected before prefix reuse.
export function directCost(
  a: Trace,
  blocks: number,
  placement: Placement,
  fail: boolean,
  bw: number,
  us: number,
  queue: number,
) {
  const prefix = a.s.block * blocks
  const hits = placement === 'host' || placement === 'storage' ? prefix : 0
  const saved = placement === 'hbm' ? prefix : fail ? 0 : hits
  const read = placement === 'storage' ? a.objectSize * blocks : 0
  const success = hits && !fail ? a.payload * blocks : 0
  const compute = prefix + 1 - saved
  const fixed = queue + 1
  const cold = fixed + ((prefix + 1) * us) / 1000
  const submit = hits ? 0.1 : 0
  const backend = (read / GiB / bw) * 1000
  const device = hits ? ((a.payload * blocks) / GiB / 32) * 1000 : 0
  const forward = (compute * us) / 1000
  const total = fixed + submit + backend + device + forward
  const threshold = saved ? ((submit + backend + device) * 1000) / saved : null
  return {
    prefix,
    hits,
    saved,
    read,
    success,
    compute,
    fixed,
    cold,
    submit,
    backend,
    device,
    forward,
    total,
    threshold,
  }
}
