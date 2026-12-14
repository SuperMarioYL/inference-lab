export const range = (n: number) => Array.from({ length: n }, (_, i) => i)
export const layers = 6
export const pages = [3, 7, 2, 6, 11, 10, 1, 0, 8, 5, 14, 13, 15, 12, 9, 4]
export const phases = ['查找', '分配', '加载', '计算', '保存', '释放']
export interface Config {
  size: number
  length: number
  edits: number[]
  local: boolean
  ucm: boolean
  missing: number
  fail: boolean
  layerwise: boolean
  bandwidth: number
  compute: number
  hot: number
  rankMiss: boolean
  backend: 'Posix' | '3FS' | 'Mooncake'
  compressed: boolean
  saved: number[]
}
export const initial: Config = {
  size: 4,
  length: 18,
  edits: [],
  local: true,
  ucm: true,
  missing: -1,
  fail: false,
  layerwise: false,
  bandwidth: 12,
  compute: 0.36,
  hot: 0,
  rankMiss: false,
  backend: 'Posix',
  compressed: false,
  saved: [],
}

// Only for coloring and displaying keys. Compare token prefixes exactly for cache identity.
export function digest(tokens: number[]) {
  let h = 2166136261
  for (const id of tokens) h = Math.imul(h ^ id, 16777619)
  return (h >>> 0).toString(16).padStart(8, '0')
}

export type Span = { start: number; end: number; layer: number; kind: 'load' | 'compute' }
/** ms. 256 KiB per token across six layers is a workload assumption, separate from the 8-D demo head. */
export function pipeline(c: Config, bytes: number, fromHost: number, work: number) {
  const io = (bytes - fromHost) * (c.compressed ? 0.5 : 1)
  const load = bytes ? 0.04 + io / (c.bandwidth * 1e6) + bytes / 32e6 + (c.compressed ? io / 16e6 : 0) : 0
  const single = (c.compute * work) / 6
  const spans: Span[] = []
  if (load && !c.layerwise) spans.push({ kind: 'load', start: 0, end: load, layer: -1 })
  let ready = 0,
    end = 0
  for (let layer = 0; layer < layers; layer++) {
    if (c.layerwise && load) {
      // Submit L(n+1) after waiting for L(n), immediately before computing L(n).
      const start = layer ? Math.max(ready, end - single) : 0
      ready = start + load / layers
      spans.push({ kind: 'load', start, end: ready, layer })
    } else ready = load
    const start = Math.max(ready, end)
    end = start + single
    spans.push({ kind: 'compute', start, end, layer })
  }
  return { spans, end, load, wait: end - single * layers, io }
}

export function simulate(c: Config) {
  const { length, size } = c
  const tokens = range(length).map((i) => i + 1 + (c.edits.includes(i) ? 100 : 0))
  const savedMatch = (n: number) =>
    n <= c.saved.length && tokens.slice(0, n).every((id, i) => id === c.saved[i])
  const blocks = range(Math.ceil(length / size)).map((id) => {
    const start = id * size,
      end = Math.min(length, start + size)
    const full = end - start === size
    const same = tokens.slice(0, end).every((v, i) => v === i + 1)
    const stored = full && ((same && end <= 12) || savedMatch(end)) && id !== c.missing
    return {
      id,
      start,
      end,
      full,
      page: pages[id],
      stored,
      key: full ? digest(tokens.slice(0, end)) : '—',
      local: full && end < length && c.local && ((same && end <= 4) || savedMatch(end)),
    }
  })
  let local = 0
  while (blocks[local]?.local) local++
  let hit = local
  while (c.ucm && blocks[hit]?.stored && !(c.rankMiss && hit === 1)) hit++
  const matched = (hit - local) * size
  const credit = Math.max(0, Math.min(matched, length - local * size - (c.layerwise ? 2 : 1)))
  const count = Math.ceil(credit / size)
  const failed = c.fail && count > 0
  const external = failed ? 0 : credit
  const compute = length - local * size - external
  const bytes = count * size * 262144
  const fromHost = Math.min(count, c.hot) * size * 262144
  // Drain a failed batch before retrying computation, including in the layerwise illustration.
  const timing = pipeline(failed ? { ...c, layerwise: false } : c, bytes, fromHost, compute)
  const loadIds = blocks.slice(local, local + count).map((b) => b.page)
  const saveIds = blocks
    .filter((b) => c.ucm && b.full && b.id >= local + (failed ? 0 : count))
    .map((b) => b.id)
  return {
    tokens,
    blocks,
    local: local * size,
    matched,
    credit,
    count,
    external,
    compute,
    failed,
    loadIds,
    saveIds,
    bytes,
    fromHost,
    timing,
  }
}
export type Run = ReturnType<typeof simulate>
export function inspect(run: Run, c: Config, id: number, phase: number, progress: number, layer: number) {
  const b = run.blocks[id]
  const assigned = b.local || phase >= 1
  const load = run.loadIds.includes(b.page)
  const time = traceTime(run, phase, progress)
  const completed = (kind: Span['kind']) =>
    run.timing.spans.some(
      (s) => s.kind === kind && (s.layer === layer || s.layer === -1) && s.end <= time + 1e-8,
    )
  const loaded = load && completed('load') && !run.failed
  const writing = run.saveIds.includes(id)
  const source = b.local ? '本地复用' : load ? '外部加载' : '重新计算'
  const ready = b.local || loaded || completed('compute')
  function status() {
    if (phase === 5) return '已释放引用'
    if (phase === 4 && writing) return '等待写回'
    if (b.local) return source
    if (phase === 0) return load ? '查询命中' : '未命中'
    if (phase === 1) return '已分配'
    if (loaded) return '加载就绪'
    if (ready) return '计算完成'
    if (!load) return '等待计算'
    if (run.failed && completed('load')) return '读取失败 · 重算'
    return '正在加载'
  }
  return {
    b,
    load,
    assigned,
    source,
    ready,
    text: status(),
    loaded,
    writing,
    stored: b.stored || (phase === 5 && writing && c.ucm),
  }
}
// The scrubber has semantic stops. In the overlap case the first compute starts before the last transfer completes.
export function traceTime(run: Run, phase: number, progress: number) {
  const { end, spans } = run.timing
  const start = spans.find((s) => s.kind === 'compute')!.start
  if (phase < 2) return 0
  if (phase === 2) return progress * start
  if (phase === 3) return start + progress * (end - start)
  return end
}
export function locateTime(run: Run, time: number) {
  const start = run.timing.spans.find((s) => s.kind === 'compute')!.start
  if (time < start) return 2 + time / start
  return 3 + (time - start) / (run.timing.end - start)
}
export function replay(c: Config, run: Run): Config {
  // A teaching snapshot stores one completed prompt in addition to the initial warm prefix.
  return {
    ...c,
    local: true,
    missing: c.ucm ? -1 : c.missing,
    fail: false,
    rankMiss: false,
    saved: c.ucm ? run.tokens : c.saved,
  }
}
