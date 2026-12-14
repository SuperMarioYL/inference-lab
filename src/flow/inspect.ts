import { address, clamp, type Selection } from '../atlas/address'
import verified from '../atlas/evidence/hybrid.json'
import { evaluateRow, blockReader, headIndex } from './numerics'
import { standard, samePeers, type Scenario } from './scenario'
import { visibleTo, pageKey } from './resources'
import type { ExecutionEvent, Focus, RequestTrace } from './trace'

export interface Target {
  /** Original offset while visiting an incomplete tail block. */
  preferredSlot?: number
  token: number
  query: number
  layer: number
  group: number
  rank: number
  part: number
  head: number
  dim: number
}
export function initialTarget(trace: RequestTrace): Target {
  return normalizeTarget(trace, {
    token: Math.min(trace.input.length - 1, trace.scenario.block + 5),
    query: trace.input.length - 1,
    layer: 16,
    rank: Math.floor(Math.min(3, trace.plan.globalHeads - 1) / trace.plan.heads),
    group: 0,
    part: 1,
    head: Math.min(3, trace.plan.globalHeads - 1) % trace.plan.heads,
    dim: 64,
  })
}

export function normalizeTarget(trace: RequestTrace, t: Target, patch: Partial<Target> = {}): Target {
  const p = trace.plan,
    c = trace.scenario
  const n = { ...t, ...patch }
  if (patch.token !== undefined && patch.preferredSlot === undefined) delete n.preferredSlot
  const bound = (x: number, length: number) => (Number.isInteger(x) ? clamp(x, 0, length - 1) : 0)
  n.token = bound(n.token, c.input.length + c.output - 1)
  n.query = bound(n.query, c.input.length + c.output - 1)
  n.rank = bound(n.rank, p.rankCount)
  n.layer = bound(n.layer, p.layers)
  if (patch.rank !== undefined && patch.layer === undefined) {
    n.layer = Math.floor(n.rank / c.tp) * p.layersPerStage + (n.layer % p.layersPerStage)
  }
  const group = p.groups[bound(n.group, p.groups.length)]
  if (patch.group !== undefined && !group.layers.includes(n.layer)) n.layer = group.layers[0]
  n.group = group.layers.includes(n.layer) ? group.id : p.groups.find((g) => g.layers.includes(n.layer))!.id
  n.rank = Math.floor(n.layer / p.layersPerStage) * c.tp + (n.rank % c.tp)
  n.part = bound(n.part, p.parts.length)
  n.head = bound(n.head, p.heads)
  n.dim = bound(n.dim, p.parts[n.part].width)
  return n
}

// A brief visit to a short tail must not change the coordinate a reader
// is comparing across complete blocks. Direct position edits clear this hint.
export function positionInBlock(t: Target, b: number, size: number, limit: number) {
  const offset = t.preferredSlot ?? t.token % size
  const token = Math.min(limit - 1, b * size + offset)
  return { token, preferredSlot: token % size === offset ? undefined : offset }
}

// Preserve logical coordinates when the same global KV head moves to a
// different shard. The camera and rank-local indices do not define identity.
export function remapTarget(from: RequestTrace, to: RequestTrace, t: Target) {
  if (from.scenario.block !== to.scenario.block) t = { ...t, preferredSlot: undefined }
  if (from.scenario.tp === to.scenario.tp && from.plan.globalHeads === to.plan.globalHeads)
    return normalizeTarget(to, t)
  const global = Math.min(to.plan.globalHeads - 1, headIndex(from.plan, from.scenario, t.rank, t.head))
  const rank = Math.floor(global / to.plan.heads) * Math.max(1, to.scenario.tp / to.plan.globalHeads)
  return normalizeTarget(to, { ...t, rank, head: global % to.plan.heads })
}

export function inspectTarget(run: RequestTrace, e: ExecutionEvent, t: Target) {
  const { scenario: c, plan: p, prefix } = run
  const group = p.groups[t.group]
  const block = Math.floor(t.token / c.block),
    slot = t.token % c.block
  const ref = e.state.pages.find((r) => r.group === t.group && r.block === block)
  const returned = e.returned?.find((pg) => pg.block === block && pg.group === t.group)
  const released =
    !ref &&
    (!!returned || e.kind === 'release' || (t.token < e.state.processed && e.state.retired.length > 0))
  const location = ref ? pageKey(ref, t.rank) : null
  const usable =
    !!ref && t.token < e.state.ready && !e.state.invalid.includes(ref.id) && e.kind !== 'release'
  const visible = visibleTo(group, t.token, t.query)
  const kind = p.parts[t.part]
  const rank = t.rank % c.tp
  const stage = Math.floor(t.layer / p.layersPerStage)
  const row = t.layer % p.layersPerStage
  const localHeads = p.heads
  const globalHead = headIndex(p, c, t.rank, t.head)
  const spec: Selection = {
    model: standard(c.model) ? c.model : 'gqa',
    block: c.block,
    tp: c.tp,
    rank,
    kind: c.packing,
    order: c.order,
    mode: c.strategy === 'Layerwise' ? 'Layerwise' : 'Direct',
    layer: row,
    part: t.part,
    page: ref?.id ?? 0,
    slot,
    head: t.head,
    dim: t.dim,
  }
  const geometry = standard(c.model) ? address(spec, p.pages, p.layersPerStage) : null
  const data = prefix.sources[block] ?? 'compute'
  const tokenStride = c.order === 'NHD' ? localHeads * kind.width : kind.width
  const headStride = c.order === 'NHD' ? kind.width : c.block * kind.width
  const inner = (slot * tokenStride + t.head * headStride + t.dim) * 2
  const partStart = p.parts.slice(0, t.part).reduce((x, v) => x + v.width * c.block * localHeads * 2, 0)
  const scalar = group.kind !== 'Ring' && group.kind !== 'State' && c.model !== 'v4'
  const device =
    ref && scalar ? (geometry ? geometry.deviceOffset : ref.id * group.page + partStart + inner) : null
  const phase = !run.events.some((v) => v.kind === 'lookup' && v.id <= e.id)
    ? '未查询'
    : data === 'compute'
      ? '本地计算'
      : data === 'SSD'
        ? c.backend
        : data
  const state = ref
    ? e.state.invalid.includes(ref.id)
      ? '需重算'
      : usable
        ? '可读取'
        : e.state.transferring.includes(block)
          ? e.kind === 'dispatch'
            ? '待提交'
            : '传输中'
          : '已分配，未就绪'
    : released
      ? '当前无映射'
      : '未分配'
  const source =
    t.token >= c.input.length
      ? 'Decode 追加'
      : e.state.engine === 'D'
        ? c.handoff === 'peer'
          ? 'P/D 交接'
          : t.token < Math.floor((c.input.length - 1) / c.block) * c.block
            ? '共享存储'
            : '尾部重算'
        : e.state.failed && (data === 'DRAM' || data === 'SSD')
          ? '失败后重算'
          : phase
  const readWord = blockReader(p, c, run.tokens, block, stage)
  const bits = scalar ? readWord(spec) : null
  return {
    group,
    block,
    slot,
    ref,
    returned,
    location,
    usable,
    visible,
    kind,
    globalHead,
    stage,
    row,
    spec,
    geometry,
    source,
    inner,
    tokenStride,
    headStride,
    indices: c.order === 'NHD' ? [slot, t.head, t.dim] : [t.head, slot, t.dim],
    device,
    partStart,
    bits,
    readWord,
    state,
    scalar,
    linearSlot: ref ? ref.id * c.block + slot : null,
    // A file coordinate is a layout projection, never evidence of an actual file read.
    fileOffset: geometry && c.strategy !== 'Off' ? geometry.fileOffset : null,
  }
}
export type Inspect = ReturnType<typeof inspectTarget>

export function attentionRow(trace: RequestTrace, t: Target, rope = false, temperature = 1) {
  const head = headIndex(trace.plan, trace.scenario, t.rank, t.head)
  return evaluateRow(trace.scenario, trace.plan, trace.tokens, { ...t, head }, rope, temperature)
}

export function firstDifference(a: RequestTrace, b: RequestTrace) {
  const ca = a.scenario,
    cb = b.scenario
  const differs = (...keys: (keyof Scenario)[]) => keys.some((k) => ca[k] !== cb[k])
  const changes = (kind: ExecutionEvent['kind']) => ({
    a: a.events.findIndex((e) => e.kind === kind),
    b: b.events.findIndex((e) => e.kind === kind),
    kind,
  })
  if (
    differs(
      'model',
      'fa',
      'sw',
      'deployment',
      'tp',
      'pp',
      'dp',
      'ep',
      'block',
      'platform',
      'order',
      'packing',
      'poolMiB',
      'window',
    )
  )
    return changes('boot')
  if (differs('media', 'mediaHit')) return changes('entry')
  if (differs('budget', 'chunk') || !samePeers(ca.peers, cb.peers)) return changes('queue')
  const lookup = changes('lookup')
  if (
    lookup.a >= 0 &&
    lookup.b >= 0 &&
    (differs('strategy') || JSON.stringify(a.prefix) !== JSON.stringify(b.prefix))
  )
    return lookup
  for (let i = 1; i < Math.max(a.events.length, b.events.length); i++) {
    const x = a.events[i],
      y = b.events[i]
    if (
      !x ||
      !y ||
      x.kind !== y.kind ||
      x.title !== y.title ||
      x.reason !== y.reason ||
      Math.abs(x.end - y.end) > 0.00001 ||
      x.state.failed !== y.state.failed ||
      x.state.ready !== y.state.ready ||
      x.state.accounted !== y.state.accounted
    )
      return {
        a: Math.min(i, a.events.length - 1),
        b: Math.min(i, b.events.length - 1),
        kind: (y ?? x).kind,
      }
  }
  return null
}

export function alignEvent(event: ExecutionEvent, other: RequestTrace) {
  const possible = other.events.filter(
    (x) =>
      x.kind === event.kind &&
      x.phase === event.phase &&
      (x.state.engine === event.state.engine || x.state.engine === 'M' || event.state.engine === 'M'),
  )
  const nearest = (set: ExecutionEvent[]) =>
    set.reduce((best, e) => {
      const distance = (x: ExecutionEvent) =>
        Math.abs(event.state.generated.length - x.state.generated.length) * 100000 +
        Math.abs(event.anchor - x.anchor)
      return distance(e) < distance(best) ? e : best
    })
  if (event.work && possible.length) {
    const [start, end] = event.work
    const overlapping = possible.filter(
      (other) => other.work && other.work[0] < end && other.work[1] > start,
    )
    // For example B may have skipped the entire [128,192) chunk via UCM.
    // A nearby Prefill is a useful place to resume, not the same work.
    return { id: nearest(overlapping.length ? overlapping : possible).id, skipped: !overlapping.length }
  }
  const exact = possible.find((x) => x.key === event.key && x.anchor === event.anchor)
  if (exact) return { id: exact.id, skipped: false }
  if (possible.length) return { id: nearest(possible).id, skipped: false }
  const phase = other.events.filter((x) => x.phase === event.phase)
  const after = other.events.find((x) => x.phase > event.phase)
  return { id: phase.length ? nearest(phase).id : (after?.id ?? other.events.length - 1), skipped: true }
}

export const defaultDepth: Focus[] = ['fleet', 'board', 'engine', 'pool', 'tensor', 'bits']

// Byte-for-byte RequestHasher fixtures are valid only for their plain IDs,
// mode, TP and synthetic namespace. Other experiments display a short digest.
export function replayKeys(r: RequestTrace, t: Target, edit = r.scenario.edits[0] ?? -1) {
  const s = r.scenario
  if (
    s.model !== 'gqa' ||
    s.block !== 128 ||
    s.tp !== 2 ||
    s.pp !== 1 ||
    s.strategy === 'Off' ||
    s.packing !== 'kv-first' ||
    s.order !== 'NHD' ||
    s.media ||
    s.draft
  )
    return
  if (s.input.length !== 514 || s.input.some((x, i) => x !== i + 1) || s.edits.length > 1) return
  const sample = verified.r17.find((rec) => rec.mode === s.strategy.toLowerCase() && rec.edit === edit)
  const b = Math.floor(t.token / s.block)
  const key = sample?.keys[0][b]
  if (!key || !sample) return
  return { request: key, rank: sample.keys[t.rank][b], parent: b ? sample.keys[0][b - 1] : 'SEED' }
}
