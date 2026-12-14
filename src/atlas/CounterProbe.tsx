import { useMemo, useState } from 'react'
import { Bench, Explain, Inline, Metrics, Pick } from './Elements'
import { bytes, fmt } from './address'
import { counters, inspectCounters, keys, parseCounters, type Counts } from './counters'

const example: Counts = {
  cache_load_shards_total: 32,
  cache_load_wait_shards_total: 24,
  cache_load_backend_shards_total: 16,
  cache_load_success_shards_total: 8,
  cache_posix_load_success_shards_total: 24,
  cache_load_failed_shards_total: 0,
  cache_load_bytes_total: 16777216,
  posix_s2h_bytes_total: 8388608,
}
const sample = JSON.stringify(example, null, 2)
function read(text: string) {
  try {
    return { ranks: parseCounters(text) }
  } catch (e) {
    return {
      error:
        e instanceof SyntaxError ? '请输入合法的 JSON。' : e instanceof Error ? e.message : '无法解析。',
    }
  }
}

export function CounterProbe() {
  const [text, setText] = useState(sample)
  const [rank, select] = useState('')
  const { ranks, error } = useMemo(() => read(text), [text])
  const names = ranks ? Array.from(ranks.keys()) : []
  const current = ranks?.has(rank) ? rank : names[0]
  const c = ranks?.get(current)
  const stats = c && inspectCounters(c)
  const value = (n?: number) => (n === undefined ? '—' : fmt(n))
  return (
    <Bench
      title="核对一段 UCM 计数器记录"
      caption="粘贴一个采集窗口内的 counters 字典，或 UCMConnectorStats.data 中含 counters_by_rank 的 JSON 对象。逐 rank 检查，缺失项显示为横线。内容仅在当前页面解析。"
    >
      <div className="kv-dual kv-probe">
        <div>
          <div className="kv-row">
            <b>{text === sample ? '合成示例 · 32 片' : '本地输入'}</b>
            <Inline>
              <button className="kv-text" onClick={() => setText(sample)}>
                恢复示例
              </button>
              <button className="kv-text" onClick={() => setText('')}>
                清空
              </button>
            </Inline>
          </div>
          <textarea
            spellCheck={false}
            aria-label="UCM 计数器 JSON"
            maxLength={1048576}
            value={text}
            placeholder="粘贴单个采集窗口的原始计数器"
            onChange={(e) => setText(e.target.value)}
          />
          {text && error && (
            <p role="alert" className="kv-warning">
              {error}
            </p>
          )}
          <small>
            若来自
            get_all_stats_and_clear()，使用已采集的第一个字典。不要再次清空在线服务的计数器。这里不接受
            Prometheus 累计文本，不会将缺失字段补零。
          </small>
        </div>
        <div>
          {names.length > 0 && (
            <Pick label="快照 Rank" options={names} selected={current} change={select} />
          )}
          {c && stats && (
            <>
              <Metrics
                items={[
                  ['取到时已就绪', value(stats.ready)],
                  ['已交付', value(stats.completed)],
                  ['等待减提交', value(stats.unowned)],
                ]}
              />
              <Explain>
                {stats.invalid
                  ? '总片数、等待和提交次序矛盾。先检查两个采样点、进程和统计窗口。'
                  : stats.unowned !== undefined
                    ? `等待 ${fmt(c.cache_load_wait_shards_total!)} 片，本端提交 ${fmt(c.cache_load_backend_shards_total!)} 片。若所有任务都在窗口内正常收尾，差额 ${fmt(stats.unowned)} 片可以由等待其他填充者解释。`
                    : '仅在状态、交付和等待计数能对齐，且显式记录零失败时计算等待差额。信息不足时，请结合每次派发的 handle 所有权核对。'}
                {stats.completionGap !== undefined &&
                  stats.completionGap !== 0 &&
                  ' 成功与失败片数之和与取得状态的片数不同。跨窗口任务或派发中断都可能造成差额。'}
              </Explain>
              <div className="kv-counters">
                {keys
                  .filter((k) => c[k] !== undefined)
                  .map((k) => (
                    <div key={k} className="kv-row">
                      <span>
                        <small>{counters[k]}</small>
                        <code>{k}</code>
                      </span>
                      <b>{k.endsWith('bytes_total') ? bytes(c[k]!) : fmt(c[k]!)}</b>
                    </div>
                  ))}
              </div>
            </>
          )}
        </div>
      </div>
      <p>
        Cache 与 Posix
        在任务收尾时按分片规格记账。短读、重试、压缩和跨窗口完成都会影响解读。仅凭这些数字无法还原设备命令数、成功复用位置或单请求
        TTFT。
      </p>
    </Bench>
  )
}
