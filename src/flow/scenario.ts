import { KiB, MiB, align, clamp, seq, profiles, type Packing, type Profile } from '../atlas/address'
import { groupPlan, hybridCapacity } from '../atlas/planning'

export const deployments = {
  single: '单卡',
  parallel: '单机多卡',
  cluster: '多机',
  pd: 'P/D 分离',
  epd: 'EPD 分离',
}
export const modelNames = {
  gqa: 'GQA · 32 层',
  full: '全注意力 · 5 层',
  mixed: 'FA + SWA · 混合注意力',
  mla: 'DeepSeek V3 · MLA',
  dsa: 'DeepSeek V3.2 · DSA',
  v4: 'DeepSeek V4.1 · FAWA',
  glm: 'GLM-5.3-Flash · HLA',
  qwen: 'Qwen3.8-27B · HLA',
  q32: 'Qwen3-32B',
  q235: 'Qwen3-235B-A22B',
  narrow: 'MLA · 32 层对齐例',
}
export const faults = {
  none: '正常',
  missing: '外部缺块',
  rank: 'Rank 已知缺块',
  fail: '加载失败，重算',
  abort: '加载失败，终止',
  slow: '单层慢读',
  state: '末次状态缺失',
}
export type ModelName = keyof typeof modelNames
export type Deployment = keyof typeof deployments
export type Peer = { id: number; prompt: number; target: number; decoding: boolean }

// The surrounding requests are fixed during changes to R17. In particular,
// changing its block size must not silently change R18's prompt length.
export function resizePeers(peers: Peer[], count: number) {
  const next = peers.slice(0, count)
  for (let id = 18; next.length < count; id++) {
    if (next.some((p) => p.id === id)) continue
    const decoding = id === 18
    next.push({
      id,
      prompt: decoding ? 32 : Math.floor(514 / (id - 17)),
      target: decoding ? 9 : id - 14,
      decoding,
    })
  }
  return next
}
export function samePeers(a: Peer[], b: Peer[]) {
  return (
    a.length === b.length &&
    a.every(
      (p, i) =>
        p.id === b[i].id &&
        p.prompt === b[i].prompt &&
        p.target === b[i].target &&
        p.decoding === b[i].decoding,
    )
  )
}
export type Scenario = {
  preset: number
  deployment: Deployment
  model: ModelName
  tp: number
  pp: number
  dp: number
  ep: number
  block: number
  budget: number
  chunk: number
  poolMiB: number
  strategy: 'Direct' | 'Layerwise' | 'Off'
  backend: 'Posix' | '3FS' | 'Mooncake'
  bandwidth: number
  computeUs: number
  network: number
  handoff: 'peer' | 'shared'
  input: number[]
  edits: number[]
  rewarmed: boolean
  output: number
  peers: Peer[]
  // Consecutive complete blocks, starting at logical B0. No partial tail entry.
  local: number
  host: number
  disk: number
  fault: keyof typeof faults
  faultBlock: number
  fa: number
  sw: number
  window: number
  order: 'NHD' | 'HND'
  packing: Packing
  media: boolean
  mediaHit: boolean
  sparse: number
  draft: number
  accept: number
  platform: 'cuda' | 'npu'
}
export const cases = [
  { name: '冷启动', desc: '没有已存前缀，观察第一批 KV 在哪里产生。' },
  { name: '热请求重放', desc: '重放已处理过的输入，区分本地命中、外部复用和重算。' },
  { name: '混合命中', desc: '同一个请求，前缀分布在显存、主机和存储中。' },
  { name: '多请求争用', desc: '多个序列竞争预算与物理页，观察谁被抢占。' },
  { name: '模型结构对照', desc: '锁定同一输入，比较全注意力与混合滑窗的块表。' },
  { name: '多卡推理', desc: '沿着分片、专家路由与通信，观察多个 Rank 协作。' },
  { name: 'P/D 分离', desc: '追踪同一个请求跨实例交接，区分传输与前缀复用。' },
  { name: '分层加载', desc: '比较整块等待与逐层预读，定位前向中的空档。' },
  { name: '故障恢复', desc: '等到了完成回执，为什么还要重新计算？' },
  { name: '多模态与投机解码', desc: '从媒体编码到候选验证，检查被选中的 KV。' },
]
export const numbered = (n: number) => seq(n).map((i) => i + 1)
const defaults: Scenario = {
  preset: 3,
  deployment: 'parallel',
  model: 'gqa',
  tp: 2,
  pp: 1,
  dp: 1,
  ep: 1,
  block: 128,
  budget: 128,
  chunk: 64,
  poolMiB: 256,
  strategy: 'Direct',
  backend: 'Posix',
  bandwidth: 12,
  computeUs: 18,
  network: 48,
  handoff: 'peer',
  input: numbered(514),
  edits: [],
  rewarmed: false,
  output: 4,
  peers: resizePeers([], 2),
  local: 1,
  host: 1,
  disk: 1,
  fault: 'none',
  faultBlock: 1,
  fa: 2,
  sw: 3,
  window: 256,
  order: 'NHD',
  packing: 'kv-first',
  media: false,
  mediaHit: false,
  sparse: 100,
  draft: 0,
  accept: 2,
  platform: 'cuda',
}
const variants: Partial<Scenario>[] = [
  { deployment: 'single', tp: 1, local: 0, host: 0, disk: 0, peers: [] },
  { local: 2, host: 1, disk: 1, peers: [] },
  {},
  { poolMiB: 56, local: 0, host: 0, disk: 0, peers: resizePeers([], 4), chunk: 96, budget: 192 },
  {
    model: 'full',
    deployment: 'single',
    tp: 1,
    local: 0,
    host: 0,
    disk: 0,
    strategy: 'Off',
    peers: [],
  },
  { deployment: 'cluster', model: 'dsa', tp: 4, ep: 4, dp: 2 },
  { deployment: 'pd', handoff: 'peer' },
  { strategy: 'Layerwise' },
  { fault: 'fail' },
  { deployment: 'epd', media: true, model: 'dsa', sparse: 50, draft: 3, accept: 2 },
]
export function preset(id = 3): Scenario {
  return { ...defaults, ...variants[id - 1], preset: id, input: [...defaults.input] }
}
export const split = (d: Deployment) => d === 'pd' || d === 'epd'
export const isHla = (m: ModelName) => m === 'glm' || m === 'qwen'
export const isMoe = (m: ModelName) => ['mla', 'dsa', 'q235', 'v4'].includes(m)
export const hasWindow = (m: ModelName) => m === 'mixed' || m === 'v4'
export const standard = (m: ModelName): m is Profile => Object.hasOwn(profiles, m)
export const versions = ['Direct', 'Layerwise', 'Off'] as const

export function strategyConstraint(m: ModelName, mode: Scenario['strategy']) {
  if (mode === 'Off') return ''
  if (m === 'mixed') return '普通 FA + SWA 用于 vLLM 分组。该布局不满足此版本 UCM 的 FAWA 规格。'
  if ((m === 'v4' || isHla(m)) && mode === 'Layerwise')
    return '此处使用整页或整组恢复算例，仅演示整组交付。'
  return ''
}
export function parallelConstraint(m: ModelName, pp: number) {
  if (pp === 1) return ''
  if (m === 'v4') return '当前 FAWA 不支持 PP 大于 1。'
  return ['gqa', 'narrow', 'q32'].includes(m)
    ? ''
    : '本实验只为等分的标准层布局提供 PP，其他模型使用单阶段。'
}

// Apply dependent settings in one place, for the editor, URL and both runs.
export function configure(base: Scenario, patch: Partial<Scenario>): Scenario {
  const c = { ...base, ...patch }
  const single = c.deployment === 'single'
  if (single) c.tp = c.pp = c.ep = c.dp = 1
  if (c.deployment !== 'cluster') c.tp = Math.min(c.tp, 8)
  if (patch.deployment && !single && base.deployment === 'single' && patch.tp === undefined) c.tp = 2
  if (patch.deployment === 'cluster' && base.deployment !== 'cluster' && patch.dp === undefined) c.dp = 2
  if (c.deployment === 'epd') c.media = true
  if (parallelConstraint(c.model, c.pp)) c.pp = 1
  if (!isMoe(c.model)) c.ep = 1
  if (c.deployment === 'parallel') {
    c.pp = Math.min(c.pp, 8 / c.tp)
    c.dp = Math.min(c.dp, 8 / (c.pp * c.tp))
  }
  c.ep = Math.min(c.tp * c.dp, c.ep)
  if (c.tp === 1 && c.fault === 'rank') c.fault = 'none'
  if (strategyConstraint(c.model, c.strategy)) c.strategy = c.model === 'mixed' ? 'Off' : 'Direct'
  if (c.strategy === 'Off') c.fault = 'none'
  if (c.fault === 'state' && !isHla(c.model) && c.model !== 'v4') c.fault = 'none'
  if (c.fault === 'slow' && c.strategy !== 'Layerwise') c.fault = 'none'
  if ((!split(c.deployment) || c.strategy === 'Off' || !standard(c.model)) && c.handoff === 'shared')
    c.handoff = 'peer'
  if (c.model === 'v4') c.block = 128
  if (c.model === 'glm' || c.model === 'qwen')
    c.block = hybridCapacity(c.model, c.platform, c.tp, 4, c.draft).tokens
  if (!isHla(c.model) && ![4, 16, 32, 64, 128, 256].includes(c.block)) c.block = 128
  if (!standard(c.model) || profiles[c.model].arch !== 'GQA') {
    c.packing = 'kv-first'
    c.order = 'NHD'
  }
  if (patch.input && patch.input !== base.input && !patch.edits) c.edits = []
  const n = Math.floor(c.input.length / c.block)
  c.local = clamp(c.local, 0, n)
  c.host = clamp(c.host, 0, n - c.local)
  c.disk = clamp(c.disk, 0, n - c.local - c.host)
  c.faultBlock = clamp(c.faultBlock, c.local, Math.max(c.local, c.local + c.host + c.disk - 1))
  return c
}

// Assume complete prompt blocks survived until the next request.
export function replaySettings(s: Scenario, pages: number): Partial<Scenario> {
  const full = Math.floor(s.input.length / s.block)
  const local = Math.min(full, Math.floor((s.input.length - 1) / s.block), Math.max(0, pages - 1))
  return {
    rewarmed: true,
    local,
    host: s.strategy === 'Off' ? 0 : Math.max(0, full - local),
    disk: 0,
    fault: 'none',
  }
}

export function matchesPreset(c: Scenario) {
  const base = configure(preset(c.preset), {})
  if (c.edits.length || c.input.length !== base.input.length || c.input.some((v, i) => v !== base.input[i]))
    return false
  return (Object.keys(base) as (keyof Scenario)[]).every((k) =>
    k === 'peers' ? samePeers(c.peers, base.peers) : k === 'input' || k === 'edits' || c[k] === base[k],
  )
}

export type GroupKind = 'FA' | 'SWA' | 'State' | 'Ring'
export type Group = {
  id: number
  kind: GroupKind
  layers: number[]
  labels: string[]
  width: number
  window: number
  page: number
  transient: boolean
}
export type ModelPlan = {
  layers: number
  heads: number
  globalHeads: number
  layerBytes: number
  groups: Group[]
  poolWidth: number
  pages: number
  rankCount: number
  connector: string
  blockBytes: number
  objectBytes: number
  shardBytes: number
  shardCount: number
  layersPerStage: number
  parts: { name: string; width: number; dtype: string }[]
  alignment: number
}
export function planModel(c: Scenario): ModelPlan {
  const m = c.model
  const hla = m === 'glm' || m === 'qwen' ? hybridCapacity(m, c.platform, c.tp, 4, c.draft) : null
  const isMLA = ['mla', 'dsa', 'glm', 'narrow', 'v4'].includes(m)
  const globalHeads = isMLA ? 1 : m === 'qwen' || m === 'q235' ? 4 : 8
  const heads = Math.max(1, globalHeads / c.tp)
  const width = m === 'qwen' ? 256 : 128
  const parts = isMLA
    ? [{ name: 'Latent', width: 512, dtype: 'BF16' }]
    : [
        { name: 'K', width, dtype: 'BF16' },
        { name: 'V', width, dtype: 'BF16' },
      ]
  if (m === 'dsa' || m === 'mla' || m === 'narrow') parts.push({ name: 'RoPE', width: 64, dtype: 'BF16' })
  if (m === 'dsa') parts.push({ name: 'Indexer', width: 128, dtype: 'BF16' })
  const layers = standard(m)
    ? profiles[m].layers
    : hla
      ? hla.full + hla.linear
      : m === 'v4'
        ? 2
        : m === 'mixed'
          ? c.fa + c.sw
          : 5
  const layerBytes = m === 'v4' ? 256 * KiB : parts.reduce((n, p) => n + p.width * heads * c.block * 2, 0)
  const groups: Group[] = []
  const add = (
    kind: GroupKind,
    indices: number[],
    page: number,
    labels = indices.map((l) => 'L' + l),
    columns = indices.length,
  ) => {
    groups.push({
      id: groups.length,
      kind,
      layers: indices,
      labels,
      width: columns,
      window: kind === 'SWA' ? c.window : 0,
      page,
      transient: kind === 'Ring',
    })
  }
  const layersPerStage = layers / c.pp
  let poolWidth = layerBytes * layersPerStage
  let blockBytes = poolWidth
  if (m === 'mixed') {
    const split = groupPlan(c.fa, c.sw)
    for (const names of split.groups) {
      const full = names[0].startsWith('F')
      add(
        full ? 'FA' : 'SWA',
        names.map((label) => Number(label.slice(1)) + (full ? 0 : c.fa)),
        layerBytes,
        names,
        split.width,
      )
    }
    poolWidth = split.width * layerBytes
  } else if (hla) {
    // Synthetic layer order, actual per-rank HLA Lite widths. A snapshot is
    // required at the selected common boundary, not at each historic token.
    add('FA', seq(hla.full), hla.mainPage + hla.smallPage)
    const count = m === 'glm' && c.platform === 'npu' ? 3 : Math.ceil(hla.linear / hla.mainCount)
    for (const g of seq(count))
      add(
        'State',
        seq(hla.linear)
          .filter((i) => i % count === g)
          .map((i) => i + hla.full),
        hla.recurrent + hla.conv,
      )
    poolWidth = hla.total
    blockBytes = hla.full * (hla.mainPage + hla.smallPage)
  } else if (m === 'v4') {
    add('FA', [0, 1], layerBytes)
    add('Ring', [1], 0)
    add('SWA', [0, 1], layerBytes)
  } else add('FA', seq(layers), layerBytes)
  const shardCount = c.strategy === 'Layerwise' ? layersPerStage : 1
  const shardBytes = align(blockBytes / shardCount)
  return {
    layers,
    heads,
    globalHeads,
    layerBytes,
    layersPerStage,
    parts,
    groups,
    poolWidth,
    blockBytes,
    pages: Math.floor((c.poolMiB * MiB) / poolWidth),
    shardCount,
    shardBytes,
    objectBytes: shardCount * shardBytes,
    rankCount: c.tp * c.pp,
    alignment: hla ? c.block * 2 : c.block,
    connector: c.strategy === 'Off' ? '仅 APC' : m === 'v4' ? 'FAWA' : hla ? 'HLA' : c.strategy,
  }
}

export function inputIds(c: Scenario) {
  if (!c.edits.length) return c.input
  const changes = new Set(c.edits)
  return c.input.map((id, i) => (changes.has(i) ? (id + 100) % 2147483648 : id))
}
export type Source = 'HBM' | 'DRAM' | 'SSD' | 'compute'
export interface Prefix {
  local: number
  queried: number
  credit: number
  cut: number
  sources: Source[]
  checks: { end: number; reason: string }[]
}
export function matchPrefix(c: Scenario, p: ModelPlan): Prefix {
  const n = c.input.length
  // Every cached key depends on the complete prefix. A changed token
  // invalidates its own complete block and the descendants, even if their
  // own token IDs match. Never infer a hit from a truncated display key.
  const matching = c.edits.length && !c.rewarmed ? Math.min(...c.edits) : n
  const complete = Math.floor(matching / c.block)
  const localBlocks = Math.min(c.local, complete, Math.floor((n - 1) / c.block))
  const local = localBlocks * c.block
  const external =
    c.strategy === 'Off' || c.host + c.disk === 0
      ? 0
      : Math.max(0, Math.min(complete, c.local + c.host + c.disk) - localBlocks)
  const stop =
    c.fault === 'missing' || c.fault === 'rank'
      ? Math.min(external, Math.max(0, c.faultBlock - localBlocks))
      : external
  const queried = stop * c.block
  const checks: Prefix['checks'] = []
  let cut = local + queried
  if ((isHla(c.model) || c.model === 'v4') && queried) {
    const high = cut
    cut -= cut % p.alignment
    if (cut < high) checks.push({ end: high, reason: '未对齐' })
    if (cut > local && c.fault === 'state') {
      checks.push({ end: cut, reason: c.model === 'v4' ? '缺 WA 窗口快照' : '缺必要线性状态' })
      cut -= p.alignment
    }
    if (cut > local) checks.push({ end: cut, reason: '状态齐备' })
    cut = Math.max(local, cut)
  }
  const keep = c.strategy === 'Layerwise' ? 2 + c.draft : 1
  const credit = Math.max(0, Math.min(cut - local, n - local - keep))
  const sources = seq(Math.ceil(n / c.block)).map<Source>((b) => {
    if (b < localBlocks) return 'HBM'
    if (b >= localBlocks + Math.ceil(credit / c.block)) return 'compute'
    return b < c.local + c.host ? 'DRAM' : 'SSD'
  })
  return { local, queried, credit, cut, sources, checks }
}
