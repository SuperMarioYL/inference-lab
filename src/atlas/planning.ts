import { align, KiB, seq } from './address'
import lite from './evidence/capacity.json'

/** _get_kv_cache_groups_uniform_page_size after compatibility bucketing.
 * Never use this branch to predict a different allocator's placement. */
export function groupPlan(fa: number, sw: number) {
  const small = Math.min(fa, sw),
    large = Math.max(fa, sw)
  const width = large < small * 1.5 ? large : small
  const groups = [fa, sw].flatMap((count, bucket) => {
    const n = Math.ceil(count / width)
    const names = seq(count).map((i) => (bucket ? 'W' : 'F') + i)
    return seq(n).map((i) => names.filter((_, index) => index % n === i))
  })
  return { groups, width, missing: groups.length * width - fa - sw }
}

export type PageType = 'attention' | 'mamba' | 'mla'
export function alignSpec(type: PageType, sourceKiB: number, maxKiB: number, block: number) {
  const divisible = maxKiB % sourceKiB === 0
  if (type === 'mla' && !divisible) return null
  if (type !== 'mamba' && divisible) return { tokens: (block * maxKiB) / sourceKiB, unused: 0 }
  return { tokens: block, unused: (maxKiB - sourceKiB) * KiB }
}

// Two equal-sized shared pools overlay each group's address range.
// l is local to the descriptor, not a global layer index.
export function allocation(
  page: number,
  layers: number,
  count: number,
  blockOuter: boolean,
  l: number,
  p: number,
) {
  const layerStride = blockOuter ? page : page * count
  const blockStride = blockOuter ? page * layers : page
  return { layerStride, blockStride, offset: l * layerStride + p * blockStride }
}

/** UCMHLALiteConnector._compute_hla_block_data_size, model fallback only.
 * Both reference models store conv history and main KV in BF16.
 * The resulting unit is bytes per physical block ID on one rank. */
export function hybridCapacity(
  model: keyof typeof lite.configs,
  device: 'cuda' | 'npu',
  tp: number,
  ssmBytes: number,
  spec: number,
) {
  const cfg = lite.configs[model]
  const full = cfg.num_full_attn_layers + Number(spec > 0)
  const linear = cfg.num_linear_layers
  const convWidth =
    cfg.linear_num_key_heads * cfg.linear_key_head_dim * 2 +
    cfg.linear_num_value_heads * cfg.linear_value_head_dim
  const history = cfg.linear_conv_kernel_dim - 1 + spec
  const conv = (history * convWidth * 2) / tp
  const recurrent =
    (cfg.linear_num_value_heads * cfg.linear_key_head_dim * cfg.linear_value_head_dim * ssmBytes) / tp
  const mla = 'is_glm5next' in cfg
  const faPerToken = mla
    ? (cfg.kv_lora_rank + cfg.qk_rope_head_dim) * 2
    : 2 * cfg.head_dim * 2 * Math.max(1, cfg.num_key_value_heads / tp)
  const kernel = mla ? 128 : 16
  const tokens = align(Math.ceil((conv + recurrent) / faPerToken), kernel)
  const mainPage = tokens * faPerToken
  const mainCount = mla && device === 'npu' ? Math.ceil(linear / 3) : Math.min(full, linear)
  const entries = mla ? tokens / cfg.index_kpool : 0
  const entryBytes = mla ? (device === 'npu' ? cfg.index_head_dim * 2 : cfg.index_head_dim + 4) : 0
  const smallPage = entries * entryBytes
  const total = mainPage * mainCount + smallPage * full
  const measured = lite.rows.find(
    (r) =>
      r.key === model &&
      r.device === device &&
      r.tp === tp &&
      r.spec === spec &&
      r.state === (ssmBytes === 4 ? 'float32' : 'bfloat16'),
  )
  return {
    convWidth,
    history,
    conv,
    recurrent,
    faPerToken,
    kernel,
    tokens,
    unused: mainPage - conv - recurrent,
    mainPage,
    mainCount,
    full,
    linear,
    smallPage,
    entries,
    entryBytes,
    total,
    verified: total === measured?.size,
  }
}

/** 8 FA blocks. Snapshot slot n (zero-based) ends at (n+1)*128. */
export function resume(missing: number, stateA: number, stateB: number) {
  const fa = missing < 0 ? 8 : missing
  const candidates = seq(fa).map((i) => fa - i)
  function inspect(alignment: number, states: Record<string, number>) {
    const steps: { end: number; absent: string[] }[] = []
    for (const b of candidates) {
      if (b % alignment) continue
      const absent = Object.keys(states).filter((key) => b - 1 === states[key])
      steps.push({ end: b * 128, absent })
      if (!absent.length) return { steps, end: b * 128 }
    }
    return { steps, end: 0 }
  }
  const hla = inspect(2, { A: stateA, B: stateB })
  const fawa = inspect(1, { WA: stateA })
  return { fa: fa * 128, hla: hla.end, fawa: fawa.end, checks: { HLA: hla.steps, FAWA: fawa.steps } }
}

export function ghostSlots(dcp: number, hasIndex: boolean, scale: boolean) {
  // Separate SFA data and replicated indexer / scale columns in this worked example.
  const sizes = [131072, 16384, 32768 * dcp, ...(scale ? [512 * dcp] : [])]
  let cursor = 0
  const entries = sizes.map((length, i) => {
    const real = i < 2 || hasIndex
    const offset = cursor
    cursor += length
    return { name: ['Latent', 'RoPE', 'Indexer', 'Scale'][i], real, length, offset }
  })
  const copied = entries.reduce((total, e) => total + (e.real ? e.length : 0), 0)
  return { entries, copied, span: cursor, physical: align(cursor) }
}

export function signature(n: number) {
  // Ascend FAWA fixture with two 256 KiB pages per FA/WA block.
  // n=0 represents the bounded prefix replay fixture, not zero window size.
  return { fa: 2 * 256 * KiB, wa: 2 * n * 256 * KiB, tailTokens: 128 * n, tailBlocks: n }
}

// Packed V4.1 fixture. Value records are contiguous, followed by a separate
// scale plane. The extra 128 bytes are in the CPU test's stride, not payload.
export const packedFormats = [
  { name: 'MLA · FP8', value: 576, scale: 8 },
  { name: 'MLA · MXFP8', value: 512, scale: 16 },
  { name: 'MLA · NVFP4', value: 256, scale: 32 },
  { name: 'Indexer · FP8', value: 128, scale: 4 },
  { name: 'Indexer · MXFP4', value: 64, scale: 4 },
]
export function packedTransfer(format: number, half: number) {
  const { value, scale } = packedFormats[format]
  const rows = [64, 32].map((states) => {
    const page = states * (value + scale)
    const stride = page + 128
    const begin = (states / 2) * half
    const values = (states / 2) * value
    const scales = (states / 2) * scale
    return {
      states,
      page,
      stride,
      begin,
      values,
      scales,
      valueStart: begin * value,
      scaleStart: states * value + begin * scale,
    }
  })
  return { rows, segments: rows.flatMap((row) => [row.values, row.scales]) }
}
