/** Byte geometry for one uncompressed, single-stage KV object.
 * p is a tensor row (not necessarily a live vLLM page). s/h/d are zero based.
 * Only BF16 dense pages are decoded. Other layouts have separate case studies.
 */
export const KiB = 1024
export const MiB = KiB * 1024
export const GiB = MiB * 1024
export const align = (n: number, a = 4096) => Math.ceil(n / a) * a
export const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 })
export const hex = (n: number, digits = 2) => n.toString(16).padStart(digits, '0')
export function bytes(n: number) {
  if (!n) return '0 B'
  const [size, unit] =
    n >= GiB ? [GiB, 'GiB'] : n >= MiB ? [MiB, 'MiB'] : n >= KiB ? [KiB, 'KiB'] : [1, 'B']
  return fmt(n / size) + ' ' + unit
}
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.trunc(n)))
export const seq = (n: number) => Array.from({ length: n }, (_, i) => i)
export const pageCount = 8

// Dimensions follow the models in docs/docs-site/docs/assets/model-configs.js.
// The demo stops before backend-specific reshaping, sparse side buffers and MTP.
export const profiles = {
  gqa: {
    name: 'GQA · 32 层',
    layers: 32,
    heads: 8,
    arch: 'GQA',
    comment: 'CPU 参考布局。每层把 K、V 按序拼接，头维均为 128。',
  },
  q32: {
    name: 'Qwen3-32B',
    layers: 64,
    heads: 8,
    arch: 'GQA',
    comment: '取仓库内置头数和层数。这里只看 KV，忽略模型权重、激活与图内存。',
  },
  q235: {
    name: 'Qwen3-235B-A22B',
    layers: 94,
    heads: 4,
    arch: 'GQA',
    comment: 'MoE 路由改变专家计算，完整注意力的 KV 仍按每层 4 个全局 KV 头核算。',
  },
  mla: {
    name: 'DeepSeek V3 · MLA',
    layers: 61,
    heads: 1,
    arch: 'MLA',
    comment: '分开存储 512 维 latent 和 64 维旋转位置分量。采用 BF16 分离视图算例。',
  },
  dsa: {
    name: 'DeepSeek V3.2 · DSA',
    layers: 61,
    heads: 1,
    arch: 'DSA',
    comment: '沿用仓库容量示例，在 MLA 之外单列 128 维 BF16 索引。量化和共享索引另见专题 03。',
  },
  narrow: {
    name: 'MLA · 32 层对齐例',
    layers: 32,
    heads: 1,
    arch: 'MLA',
    comment: '为观察对齐构造的 32 层算例，块大小设为 16 时每层载荷 18 KiB。',
  },
} as const
export type Profile = keyof typeof profiles
export type Packing = 'kv-first' | 'split-view' | 'fused'
export const packings: Record<Packing, string> = {
  'kv-first': '分离 · [2, P, …]',
  'split-view': '交错 · 两个视图',
  fused: '融合 · [P, 2, …]',
}
export const blockSizes = [16, 32, 64, 128, 256]
export const tpOptions = [1, 2, 4, 8, 16]
export interface Selection {
  model: Profile
  block: number
  tp: number
  rank: number
  kind: Packing
  order: 'NHD' | 'HND'
  mode: 'Direct' | 'Layerwise'
  layer: number
  part: number
  page: number
  slot: number
  head: number
  dim: number
}
export const initialSelection: Selection = {
  model: 'gqa',
  block: 128,
  tp: 1,
  rank: 0,
  kind: 'kv-first',
  order: 'NHD',
  mode: 'Direct',
  layer: 16,
  part: 1,
  page: 7,
  slot: 5,
  head: 3,
  dim: 64,
}
export function partsFor(model: Profile) {
  if (profiles[model].arch === 'GQA')
    return [
      { name: 'K', width: 128 },
      { name: 'V', width: 128 },
    ]
  const parts = [
    { name: 'Latent', width: 512 },
    { name: 'RoPE', width: 64 },
  ]
  if (model === 'dsa') parts.push({ name: 'Indexer', width: 128 })
  return parts
}
export function normalizeSelection(input: Partial<Selection>, rows = pageCount): Selection {
  const s = { ...initialSelection, ...input }
  if (typeof s.model !== 'string' || !Object.hasOwn(profiles, s.model)) s.model = 'gqa'
  const p = profiles[s.model],
    parts = partsFor(s.model)
  if (!tpOptions.includes(s.tp)) s.tp = 1
  if (!blockSizes.includes(s.block)) s.block = 128
  if (p.arch !== 'GQA' || typeof s.kind !== 'string' || !Object.hasOwn(packings, s.kind))
    s.kind = 'kv-first'
  if (p.arch !== 'GQA' || s.order !== 'HND') s.order = 'NHD'
  if (s.mode !== 'Layerwise') s.mode = 'Direct'
  const bound = (x: number, n: number) => (Number.isInteger(x) ? clamp(x, 0, n - 1) : 0)
  s.rank = bound(s.rank, s.tp)
  s.part = bound(s.part, parts.length)
  s.layer = bound(s.layer, p.layers)
  s.page = bound(s.page, rows)
  s.slot = bound(s.slot, s.block)
  s.head = bound(s.head, Math.max(1, p.heads / s.tp))
  s.dim = bound(s.dim, parts[s.part].width)
  return s
}

export function address(s: Selection, rows = pageCount, stageLayers = profiles[s.model].layers as number) {
  const profile = { ...profiles[s.model], layers: stageLayers }
  const heads = Math.max(1, profile.heads / s.tp)
  const replicas = (s.tp * heads) / profile.heads
  const headStart = Math.floor(s.rank / replicas) * heads
  const parts = partsFor(s.model).map((p) => ({ ...p, bytes: p.width * s.block * heads * 2 }))
  const part = parts[s.part]
  const partStart = parts.slice(0, s.part).reduce((sum, p) => sum + p.bytes, 0)
  const pageBytes = parts.reduce((sum, p) => sum + p.bytes, 0)
  const payload = pageBytes * profile.layers
  const perLayer = s.mode === 'Layerwise'
  const shardCount = perLayer ? profile.layers : 1
  const logicalShard = perLayer ? pageBytes : payload
  const shardSize = align(logicalShard)
  const objectSize = shardCount * shardSize
  const fused = s.kind === 'fused'
  const nSegments = fused ? 1 : parts.length
  const realSegments = profile.layers * nSegments
  const shape = perLayer ? [profile.layers, 1, nSegments] : [1, realSegments]
  const tokenStride = s.order === 'NHD' ? heads * part.width : part.width
  const headStride = s.order === 'NHD' ? part.width : s.block * part.width
  const strides = s.order === 'NHD' ? [tokenStride, headStride, 1] : [headStride, tokenStride, 1]
  const inner = (s.slot * tokenStride + s.head * headStride + s.dim) * 2
  const blockStride = s.kind === 'kv-first' ? part.bytes : pageBytes
  const copySize = fused ? pageBytes : part.bytes
  const viewSpan = (rows - 1) * blockStride + copySize
  // Both a split view and a fused one can refer to the same underlying allocation.
  // Split views already incorporate the component's base offset in data_ptr().
  const localOffset = inner + (fused ? partStart : 0)
  const componentBase = s.kind === 'kv-first' ? rows * partStart : fused ? 0 : partStart
  const deviceOffset = s.page * blockStride + localOffset
  const allocationOffset = componentBase + deviceOffset
  const shardIndex = perLayer ? s.layer : 0
  const shardOffset = shardIndex * shardSize
  const segmentIndex = (perLayer ? 0 : s.layer * nSegments) + (fused ? 0 : s.part)
  const segmentOffset = (perLayer ? 0 : s.layer * pageBytes) + (fused ? 0 : partStart)
  const fileOffset = shardOffset + segmentOffset + localOffset
  const entrySize = payload / s.block
  return {
    s,
    rows,
    profile,
    heads,
    replicas,
    headStart,
    globalHead: headStart + s.head,
    parts,
    part,
    partStart,
    pageBytes,
    payload,
    perLayer,
    shardCount,
    logicalShard,
    shardSize,
    objectSize,
    nSegments,
    realSegments,
    shape,
    tokenStride,
    headStride,
    strides,
    inner,
    blockStride,
    copySize,
    viewSpan,
    localOffset,
    componentBase,
    deviceOffset,
    allocationOffset,
    shardIndex,
    shardOffset,
    segmentIndex,
    segmentOffset,
    fileOffset,
    entrySize,
    pad: objectSize - payload,
  }
}
export type Trace = ReturnType<typeof address>

export function rowCoordinate(a: Trace, row: number) {
  const first = a.s.order === 'NHD'
  return {
    slot: first ? Math.floor(row / a.heads) : row % a.s.block,
    head: first ? row % a.heads : Math.floor(row / a.s.block),
  }
}

export function decodeAddress(a: Trace, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= a.objectSize)
    return { kind: 'outside' } as const
  const shard = Math.floor(offset / a.shardSize)
  const relative = offset % a.shardSize
  if (relative >= a.logicalShard) return { kind: 'padding', shard } as const
  const layer = a.perLayer ? shard : Math.floor(relative / a.pageBytes)
  let rest = relative % a.pageBytes
  for (const [part, p] of a.parts.entries()) {
    if (rest >= p.bytes) {
      rest -= p.bytes
      continue
    }
    const index = Math.floor(rest / 2)
    const dim = index % p.width
    const row = Math.floor(index / p.width)
    const { slot, head } = rowCoordinate(a, row)
    return { kind: 'value', shard, lane: rest % 2, coord: { layer, part, slot, head, dim } } as const
  }
  throw Error('Inconsistent page geometry')
}

export function identity(s: Selection) {
  // Stable lab layout description. Real UCM uses its own RequestHasher and namespace.
  const { model, block, tp, rank, mode, order, kind } = s
  return [model, 'bf16-le', block, tp, rank, mode, order, kind].join('/')
}

// Each conversion is synchronous and returns a number, never the view.
// A 4K query evaluates half a million conversions for one 128-wide head.
const word = new DataView(new ArrayBuffer(4))
export function bf16Bits(value: number) {
  word.setFloat32(0, value)
  const u = word.getUint32(0)
  if ((u & 0x7f800000) === 0x7f800000) return Number.isNaN(value) ? 0x7fc0 : u >>> 16
  return (u + 0x7fff + ((u >>> 16) & 1)) >>> 16
}
export function bf16Value(bits: number) {
  word.setUint32(0, bits << 16)
  return word.getFloat32(0)
}
export function bf16String(bits: number) {
  const n = bf16Value(bits)
  return Object.is(n, -0) ? '-0' : String(Number(n.toPrecision(7)))
}
export function bytePair(bits: number) {
  return hex(bits & 255) + ' ' + hex(bits >>> 8)
}

// Sample values are deterministic in logical coordinates. The same scalar therefore
// survives a layout change even though its raw offset can move.
export function sampleBits(s: Pick<Selection, 'slot' | 'dim' | 'head' | 'layer' | 'part'>) {
  const variation =
    (s.slot - 5) * 37 + (s.dim - 64) * 3 + (s.head - 3) * 11 + (s.layer - 16) * 7 + (s.part - 1) * 21
  return 0x3fc0 + (variation & 63) - (variation & 64)
}
export type WordReader = (s: Selection) => number
export function sampleWindow(a: Trace, start: number, length: number, read: WordReader = sampleBits) {
  const data = new Uint8Array(length)
  for (let pos = 0; pos < length; pos++) {
    const decoded = decodeAddress(a, start + pos)
    if (decoded.kind === 'value') data[pos] = read({ ...a.s, ...decoded.coord }) >>> (decoded.lane * 8)
  }
  return data
}
export function sampleFile(a: Trace, read: WordReader = sampleBits) {
  const data = new Uint8Array(a.objectSize)
  // Reuse one short period per row so even a large GQA sample is quick to export.
  const s = { ...a.s }
  const view = new DataView(data.buffer)
  for (s.layer = 0; s.layer < a.profile.layers; s.layer++) {
    let offset = s.layer * (a.perLayer ? a.shardSize : a.pageBytes)
    for (s.part = 0; s.part < a.parts.length; s.part++) {
      const w = a.parts[s.part].width
      for (let i = 0; i < s.block * a.heads; i++) {
        s.slot = s.order === 'NHD' ? Math.floor(i / a.heads) : i % s.block
        s.head = s.order === 'NHD' ? i % a.heads : Math.floor(i / s.block)
        const row = read({ ...s, dim: 0 })
        for (let d = 0; d < w; d++) {
          view.setUint16(offset, 0x3fc0 + (((row - 0x3fc0 + 3 * d + 64) & 127) - 64), true)
          offset += 2
        }
      }
    }
  }
  return data
}
