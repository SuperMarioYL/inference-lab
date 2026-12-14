import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import {
  download,
  Bench,
  Block,
  Eq,
  Explain,
  Inline,
  Jump,
  Metrics,
  ModelChoice,
  Mode,
  PackingChoice,
  Pick,
  Scale,
  Segments,
  Sources,
  Switcher,
} from './Elements'
import type { PanelProps } from './Models'
import type { Studio } from './useAtlas'
import { bytes, fmt, hex, seq } from './address'
import { baselineIO, readPlanCsv, type Fault } from './io'

const faults: Record<Fault, string> = {
  none: '首次成功',
  again: 'EAGAIN 一次',
  short: '短读一半',
  notFound: 'ENOENT',
  timeout: '排队超时',
}
function Conditions({ lab, backend = false }: { lab: Studio; backend?: boolean }) {
  const { io, tune } = lab
  return (
    <>
      <Inline>
        <Mode lab={lab} />
        <Block lab={lab} />
        <PackingChoice lab={lab} />
        <ModelChoice lab={lab} />
      </Inline>
      <div className="kv-axes kv-grid">
        <Scale
          label="不同块数"
          min={1}
          max={16}
          value={io.objects}
          change={(objects) => tune({ objects })}
        />
        <Scale
          label="主机就绪占比"
          max={100}
          step={5}
          value={io.ready}
          change={(ready) => tune({ ready })}
          unit="%"
        />
        <Scale
          label="其余中等待同槽"
          max={100}
          step={5}
          value={io.joining}
          change={(joining) => tune({ joining })}
          unit="%"
        />
      </div>
      {backend && (
        <Inline>
          <Segments
            label="引擎"
            items={['aio', 'psync'] as const}
            value={io.engine}
            change={(engine) => tune({ engine, fault: io.fault === 'again' ? 'none' : io.fault })}
          />
          <Pick
            label="首个冷分片"
            selected={io.fault}
            options={(Object.keys(faults) as Fault[]).filter((f) => io.engine === 'aio' || f !== 'again')}
            change={(fault) => tune({ fault })}
            names={(f) => faults[f]}
          />
          <Switcher label="允许备用后端" state={io.retry} click={() => tune({ retry: !io.retry })} />
        </Inline>
      )}
      <div className="kv-row">
        <small>主机就绪数与等待数分别向下取整。「等待同槽」只算本调用，填充者在别处统计。</small>
        <button className="kv-text" onClick={() => tune(baselineIO)}>
          清除 I/O 条件
        </button>
      </div>
    </>
  )
}
function ShardMap({ lab }: { lab: Studio }) {
  const { a, s, choose, runs: r, io } = lab
  const [object, inspect] = useState(0)
  const key = Math.min(object, io.objects - 1)
  const selected = r.plan[a.shardIndex * io.objects + key]
  const sheet = seq(a.shardCount)
  const legend = { ready: '主机已就绪', joining: '等待同槽填充', cold: '本端提交后端读取' }
  const active = s.layer * a.nSegments + (a.nSegments === 1 ? 0 : s.part)
  const segments = seq(a.realSegments)
  return (
    <>
      <div className="kv-row">
        <h3>键 {key} · 由分片散布到设备段</h3>
        <code>
          L{s.layer} · {a.part.name}　{bytes(a.copySize)} / 段
        </code>
      </div>
      <div className="kv-fanout">
        <div>
          {sheet.map((i) => (
            <button
              key={i}
              title={'S' + i + ' · ' + bytes(a.shardSize)}
              aria-pressed={i === a.shardIndex}
              aria-label={'定位分片 ' + i}
              onClick={() => (a.perLayer ? choose({ layer: i }) : lab.goto(22))}
            >
              {a.perLayer ? '' : 'S0　·　' + bytes(a.shardSize) + '　→　' + a.realSegments + ' 段'}
            </button>
          ))}
        </div>
        <svg viewBox="0 0 1000 64" preserveAspectRatio="none" aria-hidden="true">
          {segments.map((i) => {
            const n = a.perLayer ? a.nSegments : a.realSegments
            const source = ((Math.floor(i / n) + 0.5) / a.shardCount) * 1000
            const dest = ((i + 0.5) / a.realSegments) * 1000
            return (
              <path
                key={i}
                d={`M${source} 0 C${source} 25,${dest} 30,${dest} 64`}
                stroke={active === i ? 'var(--orange)' : 'var(--accent)'}
                fill="none"
                opacity={active === i ? 1 : 0.39}
                vectorEffect="non-scaling-stroke"
                strokeWidth={active === i ? 2.2 : 1}
              />
            )
          })}
        </svg>
        <div>
          {segments.map((i) => {
            const layer = Math.floor(i / a.nSegments),
              part = a.nSegments === 1 ? s.part : i % a.nSegments
            const name = `L${layer} · ${a.nSegments === 1 ? 'KV' : a.parts[part].name}`
            return (
              <button
                key={i}
                title={name}
                aria-label={'选择设备段 ' + name}
                aria-pressed={active === i}
                onClick={() => choose({ layer, part })}
              />
            )
          })}
        </div>
      </div>
      <div className="kv-row">
        <small>上排为 Store 分片，下排为设备段。按段数排布，连线表示归属。点选下排可改变跟踪坐标。</small>
        <button
          className="kv-text"
          onClick={() => download('read-plan-' + s.mode + '.csv', readPlanCsv(a, r))}
        >
          <Download />
          导出读取计划 CSV
        </button>
      </div>
      <div className="kv-io-map">
        {seq(io.objects).map((i) => (
          <div key={i} className="kv-stripes">
            <code>键 {i}</code>
            <div>
              {sheet.map((k) => {
                const row = r.plan[k * io.objects + i]
                const title = `键 ${i} · 分片 ${k}　${legend[row.state]} · +${fmt(row.offset)} B`
                return (
                  <button
                    className={row.state}
                    title={title}
                    aria-label={title}
                    key={k}
                    aria-pressed={key === i && a.shardIndex === k}
                    onClick={() => {
                      inspect(i)
                      if (a.perLayer) choose({ layer: k })
                    }}
                  />
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="kv-legend">
        <span>主机就绪 {r.hot}</span>
        <span>等待其他填充者 {r.followers}</span>
        <span>提交后端 {r.cold}</span>
      </div>
      <Eq>
        键 {key} · shard {a.shardIndex}　{legend[selected.state]}
        <br />
        文件 [0x{hex(selected.offset, 8)}, 0x{hex(selected.offset + a.shardSize, 8)}) · 目标位于片内 +
        {fmt(a.fileOffset - a.shardOffset)} B
      </Eq>
      <small>
        示例按键号依次填入就绪、等待和冷分片。CSV
        每行对应一个分片，按层再按键列出正常路径的请求。仅冷分片计入本端读取计划，未注入失败或重试。
      </small>
    </>
  )
}

function Counts({ lab }: { lab: Studio }) {
  const { a, runs: r, io } = lab
  return (
    <Bench
      title="一次批量请求，逐层对账"
      caption="限定单进程 Cache|Posix、一个 chunk 含一个块、未压缩、各层等长。每个外部键对应一个归档文件。先统计首次成功的正常路径。"
    >
      <Conditions lab={lab} />
      <div className="kv-flow kv-flow-io">
        <span>
          <small>Store 加载调用</small>
          {a.shardCount} 次
        </span>
        <span>
          <small>设备地址段</small>
          {fmt(r.descriptors)}
        </span>
        <span>
          <small>Store 分片</small>
          {fmt(r.n)}
        </span>
        <span>
          <small>首次后端数据读</small>
          {fmt(r.cold)} 次
        </span>
      </div>
      <ShardMap lab={lab} />
      <Metrics
        items={[
          ['外部对象', fmt(io.objects)],
          ['每次后端读', bytes(a.shardSize)],
          ['首次后端载荷', bytes(r.submitted)],
          ['H2D 有效载荷', bytes(r.devices)],
        ]}
      />
      <Explain>
        {a.perLayer
          ? `各层分别提交，每次含 ${io.objects} 个块的对应分片。可点选任意一行的分片。`
          : 'Direct 把这批块的地址列表一起下发，主机按每块一个分片聚合。'}
        当前需等待的 {r.wait} 个分片中，有 {r.followers} 个由别的请求填充。后端数据读次数与 DMA 数或 NVMe
        命令数没有固定比例。
      </Explain>
      <Jump lab={lab} id={24}>
        追踪系统调用和异常
      </Jump>
    </Bench>
  )
}

function CopyPath({ lab }: { lab: Studio }) {
  const { a, s, choose } = lab
  const [load, direction] = useState(0),
    [transfer, set] = useState(0)
  const indices = seq(a.realSegments / a.shardCount)
  const [lo, hi] = [a.segmentOffset, a.segmentOffset + a.copySize]
  return (
    <Bench
      title="设备地址数组与单个连续缓冲"
      caption="选择一个段，设备地址、主机偏移和文件位置同时改变。普通流按分量推进，SDMA Direct 分支将整组描述交给设备复制实现。"
    >
      <Inline>
        <Mode lab={lab} />
        <PackingChoice lab={lab} />
        <Segments
          label="方向"
          items={[0, 1]}
          names={(i) => (i ? '读取 · Scatter' : '保存 · Gather')}
          change={direction}
          value={load}
        />
        <Segments
          label="拷贝流"
          items={[0, 1]}
          names={(i) => (i ? 'Ascend SDMA Direct' : '普通流')}
          value={transfer}
          change={set}
        />
      </Inline>
      <div className="kv-cells kv-gather">
        {indices.map((i) => {
          const layer = a.perLayer ? s.layer : Math.floor(i / a.nSegments)
          const part = a.nSegments === 1 ? s.part : i % a.nSegments
          return (
            <button key={i} aria-pressed={a.segmentIndex === i} onClick={() => choose({ part, layer })}>
              L{layer}
              <small>{a.nSegments === 1 ? 'KV' : a.parts[part].name}</small>
            </button>
          )
        })}
      </div>
      <div className="kv-flow">
        {(load
          ? [
              ['文件内分片', bytes(a.shardSize)],
              ['主机缓冲', '1 个起点'],
              ['设备段', indices.length + ' 个'],
            ]
          : [
              ['设备段', indices.length + ' 个'],
              ['主机缓冲', '1 个起点'],
              ['文件内分片', bytes(a.shardSize)],
            ]
        ).map(([key, v]) => (
          <span key={key}>
            <small>{key}</small>
            {v}
          </span>
        ))}
      </div>
      <Eq>
        segment[{a.segmentIndex}]　host[{fmt(lo)}, {fmt(hi)})<br />
        file[{fmt(a.shardOffset + lo)}, {fmt(a.shardOffset + hi)})
      </Eq>
      <p>
        {transfer
          ? 'SDMA Direct 使用映射后设备可见的主机别名。一次 Submit 操作接收地址数组和 sizes，不从描述符数量推断实际 DMA 次数。'
          : '默认向量接口遍历 sizes，跳过空指针或零长度分量。即使跳过复制，主机偏移仍按描述中的槽宽递增。'}
      </p>
      <Jump lab={lab} id={17} />
    </Bench>
  )
}

function Owners() {
  const [state, set] = useState(1),
    [arrive, tune] = useState(2)
  const initial = state === 0
  const early = arrive < 4
  const same = state !== 2
  const second = !same ? '独立提交' : initial || !early ? '主机已就绪' : '等待 R1'
  const lines = [
    { r: 'R1', start: 0, wait: initial ? 0 : 4 },
    { r: 'R2', start: arrive, wait: !same ? 4 : initial ? 0 : Math.max(0, 4 - arrive) },
  ]
  return (
    <Bench
      title="两个请求，同时读取同一个 shard"
      caption="固定同一对象和 shard 下标，示意填充耗时为 4 个时间单位，H2D 为 1。共享时假设缓冲没有被替换。"
    >
      <Segments
        label="初始条件"
        items={[0, 1, 2]}
        names={(v) => ['已就绪', '共享冷槽', '独立缓冲域'][v]}
        value={state}
        change={set}
      />
      <Scale label="R2 到达时刻" max={6} value={arrive} change={tune} />
      {lines.map(({ r, start, wait }) => (
        <div className="kv-stripes kv-times" key={r}>
          <code>{r}</code>
          <div>
            <span style={{ width: (100 * start) / 11 + '%' }} />
            {!!wait && (
              <span
                className={r === 'R2' && same ? 'joining' : 'cold'}
                style={{ width: (100 * wait) / 11 + '%' }}
              />
            )}
            <span className="ready" style={{ width: 100 / 11 + '%' }} />
          </div>
        </div>
      ))}
      <div className="kv-legend">
        <span>H2D</span>
        <span>等待 Owner</span>
        <span>后端填充</span>
      </div>
      <Metrics
        items={[
          ['后端提交', initial ? 0 : same ? 1 : 2],
          ['非就绪等待', lines.filter((l) => l.wait).length],
          ['H2D 交付', 2],
          ['R2 路径', second],
        ]}
      />
      <Explain>
        只有 Owner 且缓冲未就绪才走后端提交。一个请求在等待就绪并不能证明它自己发起了文件读取。
        <code>cache_load_wait_shards_total</code> 和 <code>cache_load_backend_shards_total</code> 应分开看。
      </Explain>
    </Bench>
  )
}

export function Attempts({ lab, multi = false }: { lab: Studio; multi?: boolean }) {
  const { a, runs: r, io } = lab
  return (
    <Bench
      title={multi ? '后端选择与读放大' : '从分片到数据调用'}
      caption="只对首个需要由本调用提交的冷分片注入一次事件。其余分片正常，假设已经独立派发。备用路径成功且没有第二次异常。"
    >
      <Conditions lab={lab} backend />
      <Metrics
        items={[
          ['逻辑冷片', r.cold],
          ['后端尝试', r.backendAttempts],
          ['数据调用尝试', r.attempts],
          ['完整交付片', r.success],
        ]}
      />
      <div className="kv-flow">
        <span>
          <small>首个后端</small>
          {r.cold ? 'A · ' + faults[io.fault] : '无冷片'}
        </span>
        <span>
          <small>{io.engine === 'aio' ? 'io_submit 接受' : 'pread 执行'}</small>
          {r.accepted}
        </span>
        <span>
          <small>再次选择</small>
          {r.retries ? (r.timeout ? '可重选原后端' : '备用后端 B') : '未切换'}
        </span>
        <span>
          <small>调用结果</small>
          {r.failed ? '报错' : '完整'}
        </span>
      </div>
      <Eq>
        请求字节 {bytes(r.accepted * a.shardSize)}　/　返回字节 {bytes(r.physical)}　/　完整分片{' '}
        {bytes(r.effective)}
      </Eq>
      {r.firstCold && (
        <Eq>
          首个冷片 · 键 {r.firstCold.key}　S{r.firstCold.shard}　offset = {fmt(r.firstCold.offset)}　length
          = {fmt(a.shardSize)}
        </Eq>
      )}
      <Explain>
        {r.cold === 0
          ? '本调用没有需要填充的分片。先将就绪和同槽等待比例设为 0。'
          : r.again
            ? 'AIO 一次提交一个 iocb。本例首次返回 EAGAIN，200 μs 后重试成功，实际接受的 iocb 数没有增加。'
            : r.missing
              ? 'ENOENT 在打开文件时返回 NotFound，不应算作一次数据读取，也不会触发该分支的后端重试。'
              : r.short
                ? '首个读只返回一半。部分字节消耗带宽，却没有交付一个完整分片。'
                : r.timeout
                  ? '超时发生在真正数据 I/O 之前。允许再试时，候选集可再次包含原后端。'
                  : io.engine === 'aio'
                    ? 'Posix 的 AIO 按 shard 提交一个缓冲和一段文件范围，成功完成后再校验字节数。'
                    : 'psync 遍历地址列表。在 Cache|Posix 路径，一个主机槽只传入一个起点，所以每分片一次 pread。'}{' '}
        这里只分析 LOAD。写入只选择主后端，不能套用相同重试路径。
      </Explain>
      <Sources ids={['backend', 'short', 'sys']} />
      {multi ? <Jump lab={lab} id={30} /> : <Jump lab={lab} id={29} />}
    </Bench>
  )
}

function QueueDepth({ lab }: { lab: Studio }) {
  const { a, runs, io, tune } = lab
  const [slow, setSlow] = useState(1)
  const reqTime = Math.max(io.service / 1000, (a.shardSize / io.bandwidth / 2 ** 30) * 1000)
  // Illustrate a one-time delay of the final outstanding request, after the last batch is admitted.
  const lastDelay = (slow - 1) * reqTime
  return (
    <Bench
      title="粒度与并行度的约束"
      caption="先按 BDP 估算稳态需要的在途数，再设置最后一次完成的额外延迟。只估计当前请求的冷读数据阶段，不含实际文件打开、H2D 和排队。"
    >
      <Conditions lab={lab} />
      <div className="kv-dual">
        <Scale
          label="目标带宽"
          min={1}
          max={100}
          unit=" GiB/s"
          value={io.bandwidth}
          change={(bandwidth) => tune({ bandwidth })}
        />
        <Scale
          label="平均在途时长"
          min={10}
          max={5000}
          step={10}
          unit=" μs"
          value={io.service}
          change={(service) => tune({ service })}
        />
        <Scale
          label="后端深度上限"
          min={1}
          max={128}
          value={io.depth}
          change={(depth) => tune({ depth })}
        />
        <Scale label="末次请求耗时倍数" min={1} max={12} value={slow} change={setSlow} />
      </div>
      <Metrics
        items={[
          ['所需并发', runs.needed],
          ['可用并发上限', runs.layerDepth],
          ['稳态上界', fmt(runs.rate) + ' GiB/s'],
          ['尾部追加', fmt(runs.cold ? lastDelay : 0) + ' ms'],
        ]}
      />
      <Eq>
        Q ≥ ceil(BW × T / S) = {runs.needed}　　S = {bytes(a.shardSize)}
      </Eq>
      <Explain>
        {runs.cold
          ? `按冷读载荷和稳态上界，耗时下界为 ${fmt(Math.max(reqTime, runs.idealMs))} ms。若关键路径上最后完成的一次服务独自变慢，会再多 ${fmt(lastDelay)} ms。`
          : '没有后端读取，不产生末次请求延迟。'}
        当前计算仅看同一批内可并发的 {io.objects} 个对象和深度上限。Layerwise
        受逐层提交约束。单个请求过小时提高队列上限未必有用。
      </Explain>
      <button className="kv-text" onClick={() => lab.goto('critical')}>
        打开慢层临界路径 <ArrowRight />
      </button>
    </Bench>
  )
}

export function IoTools({ lab, id }: PanelProps) {
  switch (id) {
    case 21:
      return <Counts lab={lab} />
    case 22:
      return <CopyPath lab={lab} />
    case 23:
      return <Owners />
    case 24:
      return <Attempts lab={lab} />
    case 25:
      return <QueueDepth lab={lab} />
  }
}
