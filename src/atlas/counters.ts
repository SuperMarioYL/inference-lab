export const counters = {
  ucm_hit_tokens_total: 'Connector 计入的外部命中 token',
  load_bytes_total: 'Connector 记账字节',
  cache_load_shards_total: '取得缓冲状态的分片',
  cache_load_wait_shards_total: '取到时尚未就绪',
  cache_load_backend_shards_total: '本端下发至后端',
  cache_load_success_shards_total: '取到时已就绪并交付',
  cache_posix_load_success_shards_total: '取到后等待并交付',
  cache_load_failed_shards_total: '未能交付的分片',
  cache_load_bytes_total: 'Cache 按任务尺寸记账',
  posix_s2h_bytes_total: 'Posix 按任务尺寸记账',
}
type Counter = keyof typeof counters
export type Counts = Partial<Record<Counter, number>>
export const keys = Object.keys(counters) as Counter[]

function record(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

/** Accept a single collection interval, either standalone counters or the
 * rank-keyed dictionary in UCMConnectorStats.data. Never pool ranks or impute zeros. */
export function parseCounters(text: string) {
  const raw = JSON.parse(text)
  if (!record(raw)) throw Error('需要一个 JSON 对象。')
  const ranks = Object.hasOwn(raw, 'counters_by_rank') ? raw.counters_by_rank : { 未指定: raw }
  if (!record(ranks)) throw Error('counters_by_rank 必须按 rank 分组。')
  const result = new Map<string, Counts>()
  for (const [rank, values] of Object.entries(ranks)) {
    if (!record(values)) throw Error('每个 rank 必须对应一组计数器。')
    const c: Counts = {}
    for (const k of keys) {
      if (!Object.hasOwn(values, k)) continue
      const n = values[k]
      if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw Error(k + ' 应为非负安全整数。')
      c[k] = n
    }
    if (Object.keys(c).length) result.set(rank, c)
  }
  if (!result.size) throw Error('没有可识别的原始计数器。请检查字段名或改用示例。')
  return result
}

export function inspectCounters(c: Counts) {
  const {
    cache_load_shards_total: seen,
    cache_load_wait_shards_total: wait,
    cache_load_backend_shards_total: backend,
    cache_load_success_shards_total: hot,
    cache_posix_load_success_shards_total: delayed,
    cache_load_failed_shards_total: failed,
  } = c
  const invalid =
    (seen !== undefined && wait !== undefined && wait > seen) ||
    (wait !== undefined && backend !== undefined && backend > wait)
  const completed = hot !== undefined && delayed !== undefined ? hot + delayed : undefined
  const reliable = !invalid && failed === 0 && seen !== undefined && seen === completed && wait === delayed
  return {
    invalid,
    completed,
    unowned: reliable && wait !== undefined && backend !== undefined ? wait - backend : undefined,
    ready: !invalid && seen !== undefined && wait !== undefined ? seen - wait : undefined,
    completionGap:
      seen !== undefined && completed !== undefined && failed !== undefined
        ? seen - completed - failed
        : undefined,
  }
}
