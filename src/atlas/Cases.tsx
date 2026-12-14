import { useState } from 'react'
import records from './evidence/boundary.json'
import { address, bytes, fmt, initialSelection, seq } from './address'
import { scheduleIO, submissionCost } from './io'
import { Bench, Eq, Explain, Inline, Pick, Scale, Sources } from './Elements'

const prefix = 131072
const baseBytes = address(initialSelection).entrySize
const modeName: Record<string, string> = { apc: '仅 APC', direct: 'APC + Direct', layer: 'APC + Layerwise' }

export function Boundary() {
  const [n, input] = useState(prefix),
    [block, setBlock] = useState(128),
    [resident, setResident] = useState(prefix)
  const rows = records.cases.filter((c) => c.n === n && c.size === block && c.resident === resident)
  const x = rows.find((row) => row.mode === 'direct')!
  const merged = resident === prefix
  return (
    <>
      <Bench
        title="同一份前缀，三个计数口径"
        caption="外部固定保留 128K。单组 Full Attention，只有完整块可在本地命中，未启用投机、子块查找、定制重放和额外上限。1K = 1,024。"
      >
        <Inline>
          <Pick
            label="输入长度"
            selected={n}
            options={[-1, 0, 1, 2, 2048].map((n) => prefix + n)}
            names={(v) =>
              ['128K − 1', '128K', '128K + 1', '128K + 2', '128K + 2K'][
                [-1, 0, 1, 2, 2048].indexOf(v - prefix)
              ]
            }
            change={input}
          />
          <Pick
            label="本地驻留"
            options={[prefix, 65536, 0]}
            selected={resident}
            names={(v) => (v ? v / 1024 + 'K' : '冷缓存')}
            change={setResident}
          />
          <Pick label="块大小" selected={block} options={[16, 64, 128]} change={setBlock} />
          <button className="kv-solid" onClick={() => input(n === prefix ? prefix + 1 : prefix)}>
            {n === prefix ? '追加 1 个 token' : '回到 128K 对齐点'}
          </button>
        </Inline>
        <div className="kv-table">
          <table>
            <thead>
              <tr>
                <th>路径</th>
                <th>本地复用 H</th>
                <th>外部匹配 M</th>
                <th>返回 E</th>
                <th>加载块</th>
                <th>目标载荷</th>
                <th>还需前向</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.mode} className={r.mode === 'direct' ? 'is-selected' : ''}>
                  <td>{modeName[r.mode]}</td>
                  <td>{fmt(r.local)}</td>
                  <td>{r.mode === 'apc' ? '—' : fmt(r.raw)}</td>
                  <td>{r.mode === 'apc' ? '—' : fmt(r.credit)}</td>
                  <td>{fmt(r.blocks)}</td>
                  <td>{bytes(r.blocks * block * baseBytes)}</td>
                  <td>{fmt(n - r.local - r.credit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Explain>
          {merged && n === prefix
            ? `Direct 查到 ${x.raw} 个位置，报告 ${x.credit} 个。为了取回这一段，仍须提交完整的 ${bytes(block * baseBytes)}。如果等待比省下的计算更久，首 token 反而会变慢。`
            : n < prefix
              ? `最后一块只剩 ${block - 1} 个位置，不能直接复用更长前缀的整块。`
              : merged
                ? '增加的位置位于已缓存前缀之后。N−1 没有再切掉原前缀的最后一个块，外部加载降至零。'
                : '本地驻留不足时，先到达的是驻留上限。对比 128K 与 128K + 1，外部返回值可能改变，但加载块数保持不变。'}
        </Explain>
      </Bench>
      <Bench
        title="放大 128K 之前的最后一个块"
        caption={`零基逻辑块 B${prefix / block - 1}　·　[${fmt(prefix - block)}, ${fmt(prefix)})　·　当前窗口后面还有 ${fmt(Math.max(0, n - prefix))} 个新位置。`}
      >
        {rows.map((r) => (
          <div className="kv-stripes kv-boundary" key={r.mode}>
            <span>{modeName[r.mode]}</span>
            <div className={r.local < prefix && r.local + r.raw >= prefix ? 'outlined' : ''}>
              {seq(block).map((j) => {
                const i = prefix - block + j
                return (
                  <i
                    key={j}
                    title={String(i)}
                    className={
                      i >= n ? 'void' : i < r.local ? 'resident' : i < r.local + r.credit ? 'ready' : 'cold'
                    }
                  />
                )
              })}
            </div>
            <small>
              块内算 {Math.max(0, Math.min(prefix, n) - Math.max(prefix - block, r.local + r.credit))}
            </small>
          </div>
        ))}
        <div className="kv-legend">
          <span>外部复用</span>
          <span>不在输入内</span>
          <span>前向计算</span>
          <span>本地复用</span>
          <small>外框表示整块载入范围</small>
        </div>
        <div className="kv-three">
          <div>
            <h3>本地上限</h3>
            <Eq>H = B × ⌊min(R,N−1)/B⌋</Eq>
            <p>为产生 logits 保留最后一个位置，再按块向下取整。R 为本地驻留上限。</p>
          </div>
          <div>
            <h3>外部增量</h3>
            <Eq>E = max(0,min(M,N−H−r))</Eq>
            <p>
              Direct 的 r 为 1。该版本的普通逐层路径为避免完整图回放跳过 hook，无投机时 r 为
              2。此处只扣外部额度。
            </p>
          </div>
          <div>
            <h3>搬运载荷</h3>
            <Eq>Direct · ⌈E/B⌉ × B × D</Eq>
            <p>逐层元数据则按原始命中块边界建表。32 层 × 8 个 KV 头 × 128 × 2 份 × 2 B，D 为 128 KiB。</p>
          </div>
        </div>
        <p>
          基于 135
          组控制流回放。使用真实函数计算命中和地址列表，块是否存在由测试桩指定。未计压缩、对齐与重试开销。
        </p>
        <Sources ids={['limit', 'full', 'reserve', 'credit', 'direct', 'dispatch']} />
      </Bench>
    </>
  )
}

type Timing = ReturnType<typeof scheduleIO>
const f = (n: number) => n.toFixed(3)
const methods = ['Direct', '逐层 · 均匀', '逐层 · 慢层']
function Lane({
  timeline,
  duration,
  time,
  name,
  locate,
}: {
  timeline: Timing
  duration: number
  time: number
  name: string
  locate: (f: number) => void
}) {
  const active = timeline.events.filter((e) => e.start <= time && e.end > time)
  const title = (e: Timing['events'][number]) =>
    ({ issue: '提交', read: '读取', wait: '等待', compute: '计算' })[e.kind] +
    (e.layer === -1 ? '整块' : ' L' + (e.layer + 1))
  return (
    <div className="kv-timing">
      <div className="kv-row">
        <b>{name}</b>
        <small>{active.map(title).join(' + ') || '完成'}</small>
        <code>{f(timeline.end)} ms</code>
      </div>
      {[true, false].map((upper) => (
        <div key={String(upper)} className="kv-track">
          {timeline.events
            .filter((e) => (e.kind === 'issue' || e.kind === 'read') === upper)
            .map((e) => (
              <button
                key={e.kind + e.layer}
                title={title(e) + ' · ' + f(e.start) + ' – ' + f(e.end) + ' ms'}
                aria-label={name + ' ' + title(e)}
                onClick={() => locate((e.start + e.end) / 2 / duration)}
                className={e.kind}
                style={{
                  left: (e.start / duration) * 100 + '%',
                  width: ((e.end - e.start) / duration) * 100 + '%',
                }}
              />
            ))}
          <i style={{ left: (time / duration) * 100 + '%' }} />
        </div>
      ))}
    </div>
  )
}
export function Critical() {
  const [bw, bandwidth] = useState(64),
    [compute, windowSize] = useState(4.25)
  const [factor, delay] = useState(6),
    [position, set] = useState(0.31)
  const total = 8000 / bw
  const traces = [
    scheduleIO(total, 32, compute, 1, 16, true),
    scheduleIO(total, 32, compute, 1, 16),
    scheduleIO(total, 32, compute, factor, 16),
  ]
  const duration = Math.max(...traces.map((t) => t.end))
  const [d, u, s] = traces
  const delta = s.wait - u.wait
  const advantage = d.end - s.end
  const locate =
    s.events.find((e) => e.layer === 16 && e.kind === 'wait') ??
    s.events.find((e) => e.layer === 16 && e.kind === 'read')!
  return (
    <>
      <Bench
        title="8 GiB · 32 层 · 同一请求"
        caption="128K 前缀后追加 2K，固定本地 64K、外部 64K。让第 17 层变慢，其他层分摊减少的时间。纯读取总量与总耗时不变。当前各层从 1 编号。"
      >
        <div className="kv-time-panel">
          <div>
            <Scale
              label="第 17 层服务时间"
              min={1}
              max={12}
              step={0.5}
              unit=" × 均值"
              value={factor}
              change={delay}
            />
            <Scale label="有效读取带宽" min={1} max={160} unit=" GiB/s" value={bw} change={bandwidth} />
            <Scale
              label="单层可重叠计算"
              min={0.05}
              max={12}
              unit=" ms"
              step={0.01}
              value={compute}
              change={windowSize}
            />
            <Inline>
              <button className="kv-text" onClick={() => windowSize(0.05)}>
                短窗口
              </button>
              <button className="kv-text" onClick={() => windowSize(submissionCost)}>
                C = S
              </button>
              <button
                className="kv-text"
                onClick={() => {
                  bandwidth(64)
                  delay(6)
                  windowSize(4.25)
                  set(0.31)
                }}
              >
                恢复默认
              </button>
            </Inline>
          </div>
          <div>
            {traces.map((t, i) => (
              <Lane
                key={i}
                timeline={t}
                duration={duration}
                time={position * duration}
                name={methods[i]}
                locate={set}
              />
            ))}
            <div className="kv-legend">
              <span>读取</span>
              <span>等待</span>
              <span>提交</span>
              <span>计算</span>
            </div>
            <Scale
              label="观察时刻"
              value={position}
              max={1}
              step={0.00001}
              valueText={f(position * duration) + ' ms'}
              change={set}
            />
            <button className="kv-text" onClick={() => set((locate.start + locate.end) / 2 / duration)}>
              定位 L17 {locate.kind === 'wait' ? '等待' : '读取'}
            </button>
          </div>
        </div>
        <Explain>
          <strong>
            相对均匀分布，
            {Math.abs(delta) < 0.0005
              ? '总时长相同'
              : `慢层方案${delta > 0 ? '多等' : '少等'} ${f(Math.abs(delta))} ms`}
            。
          </strong>{' '}
          逐层只能预读下一层。已全部隐藏的读取即使加速，也无法偿还其他层新增的等待。首层没有前一层计算可重叠。
        </Explain>
        <div className="kv-table">
          <table>
            <thead>
              <tr>
                <th>策略 · ms</th>
                <th>Σ 纯读取</th>
                <th>Σ 提交成本</th>
                <th>Σ 提交至等完</th>
                <th>Σ 暴露等待</th>
                <th>完成时刻</th>
              </tr>
            </thead>
            <tbody>
              {traces.map((t, i) => (
                <tr key={i}>
                  <td>{methods[i]}</td>
                  <td>{f(total)}</td>
                  <td>{f(t.cpu)}</td>
                  <td>{t.observed === null ? '—' : f(t.observed)}</td>
                  <td>{f(t.wait)}</td>
                  <td>{f(t.end)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Bench>
      <Bench title="固定读写量，哪种路径更快？">
        <Eq>
          T_Direct − T_Layerwise = Σᵢ₌₂…₃₂ min(Lᵢ, Cᵢ₋₁) − 31 S<br />
          {f(total - s.wait)} − {f(31 * submissionCost)} = {f(Math.abs(advantage) < 1e-9 ? 0 : advantage)}{' '}
          ms
        </Eq>
        <Explain>
          {Math.abs(advantage) < 1e-9 ? '两种策略持平' : advantage > 0 ? '逐层加载占优' : 'Direct 占优'}
          。左项为被覆盖的读取，右项为额外提交成本。当每层读取均慢于等长计算时，分界点是 C = S。
        </Explain>
        <p>
          本模型单请求、单 rank、一次只预读一层。固定每次串行提交 S = 0.08 ms，层 i 的服务时长为 Lᵢ，等候 Wᵢ
          = max(0,Lᵢ − Cᵢ₋₁)，W₁ = L₁。UCM 的逐层 duration
          从提交前计到等待返回，可能包含同步等待前的计算，不能把它再与 wait
          相加。未建模其他请求的工作、额外同步或采样，不是实测 TTFT。
        </p>
        <Sources ids={['duration', 'layer', 'stats']} />
      </Bench>
    </>
  )
}
