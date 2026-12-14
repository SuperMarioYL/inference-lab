import { useState } from 'react'
import {
  Bench,
  Eq,
  Explain,
  Inline,
  Jump,
  Metrics,
  Pick,
  Scale,
  Segments,
  Sources,
  Switcher,
} from './Elements'
import type { PanelProps } from './Models'
import type { Studio } from './useAtlas'
import { CounterProbe } from './CounterProbe'
import { Attempts } from './IoTools'
import { directCost, publication, type Placement } from './io'
import { address, bytes, fmt, initialSelection, normalizeSelection, pageCount, seq } from './address'
import native from './evidence/native.json'
import records from './evidence/boundary.json'

function Commit() {
  const [n, size] = useState(32),
    [count, step] = useState(31),
    [order, change] = useState<'forward' | 'reverse' | 'lastFirst'>('reverse')
  const [missing, drop] = useState(-1),
    [stale, old] = useState(false),
    [replaced, replace] = useState(false)
  const state = publication(n, order, count, missing, stale, replaced)
  return (
    <>
      <Bench
        title="分片位图 · 单个 BlockId"
        caption="逆序完成前 31 个分片，编号最大的分片已经成功，S0 仍未返回。点击位图可以屏蔽一个回调。"
      >
        <Inline>
          <Pick
            label="分片数"
            options={native.tracker}
            selected={n}
            change={(v) => {
              size(v)
              step(v - 1)
              drop(-1)
              old(false)
              replace(false)
            }}
          />
          <Segments
            label="完成次序"
            items={['forward', 'reverse', 'lastFirst'] as const}
            names={(k) => ({ forward: '正序', reverse: '逆序', lastFirst: '末片先到' })[k]}
            value={order}
            change={change}
          />
        </Inline>
        <Scale label="完成回调进度" value={count} max={n} change={step} unit={' / ' + n} />
        <div className="kv-bit-grid">
          {seq(n).map((i) => (
            <button
              key={i}
              aria-pressed={state.done.has(i)}
              className={i === missing ? 'void' : ''}
              aria-label={'分片 S' + i}
              onClick={() => {
                drop(missing === i ? -1 : i)
                old(false)
              }}
              title={state.done.has(i) ? '已就绪' : '未计入'}
            >
              {i}
            </button>
          ))}
        </div>
        <Inline>
          <button className="kv-text" onClick={() => step(Math.min(n, count + 1))} disabled={count === n}>
            下一个回调
          </button>
          <button
            className="kv-text"
            onClick={() => {
              step(n)
              drop(-1)
              old(false)
              replace(false)
            }}
          >
            补齐本代
          </button>
          <Switcher
            label="移除 S0 并用另一 inode 补交"
            state={missing === 0 && stale}
            click={() => {
              if (stale && missing === 0) {
                drop(-1)
                old(false)
              } else {
                drop(0)
                old(true)
              }
            }}
          />
          <Switcher label="提交前替换临时文件" state={replaced} click={() => replace(!replaced)} />
        </Inline>
        <Metrics
          items={[
            ['当前 inode 的位数', state.done.size + ' / ' + n],
            ['另一 inode', state.second.size],
            ['提交条件', state.complete ? '已齐备' : '等待'],
            ['归档可见', state.visible ? '是' : '否'],
          ]}
        />
        <Eq>
          {state.visible ? 'data/<BlockId>.tmp → data/<BlockId>' : 'data/<BlockId>.tmp　·　未发布新版本'}
        </Eq>
        <Explain>
          {state.complete
            ? replaced
              ? '位图已齐备，但提交前路径对应的 inode 已经变化。旧回调不能发布新一代的数据。'
              : '本代的位图已齐，假设 inode 复核与 rename 均成功。发布可见不能证明断电持久化。'
            : '完成位按 (BlockId, inode) 分开累计。同一页回调再多次也不能代替缺失的位。'}
          本机用 C++ BlockCommitTracker 核对过 32、65、128 个分片的乱序、重复及不同
          inode。文件替换和发布结果按源码分支推演。
        </Explain>
      </Bench>
    </>
  )
}

export function Rollback({ compact = false }: { compact?: boolean }) {
  const [outcome, set] = useState<'pending' | 'ok' | 'error'>('error')
  const [policy, select] = useState('recompute')
  const [scope, mark] = useState(0)
  const req = records.cases.find(
    (r) => r.n === 131073 && r.resident === 65536 && r.size === 128 && r.mode === 'direct',
  )!
  const ev = records.events[outcome]
  const fail = outcome === 'error',
    wait = outcome === 'pending',
    abort = fail && policy === 'fail'
  const usable = wait ? req.local : ev.cursor
  const rows = [
    ['查询后 · 暂定前缀', fmt(req.local + req.credit), 1],
    ['回执后 · 有效前缀', wait ? '尚未放行' : abort ? '请求终止' : fmt(usable), usable / (req.n - 1)],
    [
      '剩余前向工作',
      wait || abort ? '—' : fmt(req.n - ev.cursor),
      wait || abort ? 0 : (req.n - ev.cursor) / req.n,
    ],
  ] as const
  return (
    <>
      <Bench
        title="R7 · 128K + 1，512 个外部页"
        caption="单组完整注意力、本地 64K，外部再匹配 64K。B = 128，每块 16 MiB。一次请求的 Direct 异步任务，复用和失败按同一回执观察。"
      >
        <Inline>
          <Segments
            label="回放分支"
            items={['pending', 'ok', 'error'] as const}
            names={(i) => ({ pending: '等待中', ok: '成功', error: '注入失败' })[i]}
            value={outcome}
            change={set}
          />
          {fail && (
            <Pick label="失败策略" options={['recompute', 'fail']} selected={policy} change={select} />
          )}
        </Inline>
        <div className="kv-dual kv-failure">
          <div>
            {rows.map(([k, v, n], i) => (
              <div className="kv-cursor" key={k}>
                <div className="kv-row">
                  <span>{k}</span>
                  <code>{v}</code>
                </div>
                <div className={i === 1 && (wait || fail) ? 'void' : ''}>
                  <i
                    className={i === 2 ? 'tail' : ''}
                    style={{ width: n * 100 + '%', minWidth: n ? 1 : 0 }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="kv-counters">
            {[
              ['Δ ucm_hit_tokens_total', '+' + fmt(req.credit)],
              ['Δ load_bytes_total', '+' + bytes(ev.success_bytes)],
              ['finished_recving', ev.finished ? '{R7}' : '∅'],
              ['len(invalid_block_ids)', ev.invalid],
            ].map(([k, v]) => (
              <div className="kv-row" key={k}>
                <code>{k}</code>
                <b>{v}</b>
              </div>
            ))}
          </div>
        </div>
        <Explain>
          {wait
            ? '先写入 num_computed_tokens = 131072 并等待远端数据，当前请求还没有执行前向的资格。'
            : fail
              ? 'finished_recving 包含 R7，但目标页均无效。' +
                (abort
                  ? '策略要求结束请求，没有实际安排重算。'
                  : '首个无效页位于逻辑块 B512，512 × 128 = 65,536。调度器撤回 ' +
                    fmt(ev.undo) +
                    ' 个位置，再加最后的 1 个位置。')
              : '加载返回成功，本文件布局下的成功载荷增加 8 GiB，恢复调度后仍需生成首 token 的一个位置。'}
        </Explain>
        <div className="kv-flow">
          <span>
            <small>Scheduler · lookup</small>+65,536 token
          </span>
          <span>
            <small>EngineCore</small>WAITING_FOR_REMOTE_KVS
          </span>
          <span>
            <small>Worker · poll</small>
            {wait ? '未完成' : fail ? 'wait 异常' : 'wait 成功'}
          </span>
          <span>
            <small>处理结果</small>
            {wait ? '继续等待' : abort ? '结束请求' : fail ? '裁剪有效边界' : '恢复调度'}
          </span>
        </div>
        <p>
          这里调用了固定版本的记账、任务回收和无效块截断方法。块池与 I/O
          结果来自测试桩。一次等待失败会标记本任务的所有目标页，不等价于全部 512
          个文件都损坏。成功字节记零也不能排除部分数据已经搬运。
        </p>
      </Bench>
      {!compact && (
        <Bench
          title="反事实 · 失效范围由谁决定？"
          caption="对照只报告单个坏页的假设后端与上面的整任务异常。这里移动的是首个失效块，并非修改 Direct 的错误上报实现。"
        >
          <Scale label="首个无效页在外部区间内的索引" min={0} max={511} value={scope} change={mark} />
          <Eq>
            保留前缀 = (512 + {scope}) × 128 = {fmt((512 + scope) * 128)}　→　还需{' '}
            {fmt(req.n - (512 + scope) * 128)} 个位置
          </Eq>
          <p>
            在逐层读取的错误路径中，还需查看失败层对应请求的加载及保存页集合。多组缓存不能用一维页号跨组归因，必须检查请求级失败协议。
          </p>
        </Bench>
      )}
      <Sources ids={['tokens', 'schedule', 'invalid', 'resume', 'failure']} />
    </>
  )
}

function Compatibility({ lab }: { lab: Studio }) {
  const [mode, choose] = useState(0)
  const { a, s } = lab
  const change = [
    { order: s.order === 'HND' ? 'NHD' : 'HND' },
    { mode: a.perLayer ? 'Direct' : 'Layerwise' },
    { tp: s.tp === 16 ? 1 : s.tp * 2 },
    { kind: s.kind === 'kv-first' ? 'split-view' : 'kv-first' },
    { page: (s.page + 1) % pageCount },
  ] as const
  const b = address(normalizeSelection({ ...s, ...change[mode] }))
  const judgments = [
    'HND 与 NHD 可能让同一偏移表示不同元素。哈希中包含布局代码摘要，不代表任意运行时 stride 都进入键。需要显式核对排列。',
    '传输模式已进入当前普通 Connector 的哈希元数据。偏移相同也不能假定两个模式会使用同一个键。',
    'TP 进入命名空间。头分片或复制关系也可能变化，先核对各个 rank 持有的语义范围。',
    '两个分离视图的设备 stride 可能不同。如果 gather 次序和有效字节相同，存储载荷可以相同。仍需核对身份与类型。',
    '设备页号不在内容标识中。重新分配只需更新目的地址，无须让外部对象跟随显存页号改名。',
  ]
  return (
    <Bench
      title="把读写双方并排放置"
      caption="左边是写入时的原始描述，右边一次只改变一个条件。比较单卡、单组的原始 BF16 对象，仍需保证模型权重、tokenizer、额外语义与存储域兼容。"
    >
      <Segments
        label="改变条件"
        items={[0, 1, 2, 3, 4]}
        names={(i) => ['页内次序', '传输策略', 'TP', '张量视图', '物理页'][i]}
        value={mode}
        change={choose}
      />
      <div className="kv-table">
        <table>
          <thead>
            <tr>
              <th>观察项</th>
              <th>写入</th>
              <th>读取</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['描述', a.s.order + ' · ' + a.s.kind, b.s.order + ' · ' + b.s.kind],
                ['TP · Rank', s.tp + ' · ' + s.rank, b.s.tp + ' · ' + b.s.rank],
                ['文件大小', a.objectSize, b.objectSize],
                ['传输模式', s.mode, b.s.mode],
                ['分片大小', a.shardSize, b.shardSize],
                ['设备相对偏移', a.deviceOffset, b.deviceOffset],
                ['标量文件偏移', a.fileOffset, b.fileOffset],
                ['全局头编号', a.globalHead, b.globalHead],
              ] as const
            ).map(([k, x, y]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{x}</td>
                <td className={x !== y ? 'kv-diff' : ''}>{y}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Explain>
        {judgments[mode]}
        {mode === 0 && a.heads === 1 ? ' 当前单头算例的两种次序等效。' : ''}
        {mode === 3 && a.profile.arch !== 'GQA' ? ' 本例使用 MLA 分离分量，无法切换为 K/V 交错视图。' : ''}
      </Explain>
      <button className="kv-text" onClick={() => lab.choose(initialSelection)}>
        使用 8 头 GQA 参考布局
      </button>
    </Bench>
  )
}

function Accounting({ lab }: { lab: Studio }) {
  const [path, choose] = useState<Placement>('storage'),
    [blocks, set] = useState(8),
    [fail, inject] = useState(false)
  const [us, cost] = useState(12),
    [queue, delay] = useState(2)
  const a = address({ ...lab.s, mode: 'Direct' })
  const v = directCost(a, blocks, path, fail, lab.io.bandwidth, us, queue)
  const span = Math.max(v.cold, v.total)
  const external = v.hits > 0
  const durations = [v.fixed, v.submit, v.backend, v.device, v.forward]
  const phases = ['排队和采样', '提交', '文件读取', 'H2D', '前向计算']
  return (
    <Bench
      title="同一输入，四种驻留状态"
      caption="单 rank 上的 Direct 整组加载。输入为若干完整块加 1 个位置。按主追踪的模型和块长计算，传输模式固定为 Direct。"
    >
      <Segments
        label="缓存位置"
        items={['hbm', 'host', 'storage', 'miss'] as const}
        names={(i) => ({ hbm: 'HBM 热', host: '主机热', storage: '后端读取', miss: '全冷重算' })[i]}
        value={path}
        change={choose}
      />
      <Scale label="前缀块数" min={1} max={64} value={blocks} change={set} />
      {external && <Switcher label="传输后拒绝复用" state={fail} click={() => inject(!fail)} />}
      <Metrics
        items={[
          ['查询到的外部位置', fmt(v.hits)],
          ['后端计划读取', bytes(v.read)],
          ['成功加载载荷', bytes(v.success)],
          ['实际需算', fmt(v.compute)],
        ]}
      />
      <Eq>
        有效跳过比例 = {fmt(v.saved)} / {fmt(v.prefix + 1)} = {fmt((100 * v.saved) / (v.prefix + 1))}%
      </Eq>
      <Explain>
        {path === 'miss'
          ? '没有本地或外部前缀，执行全部位置。'
          : path === 'hbm'
            ? '本地直接复用，外部命中计数为零。'
            : fail
              ? '查询仍计入命中，错误后这些位置需要重新计算。'
              : path === 'host'
                ? '主机可直接交付，避免了文件读取，但仍有 H2D 成本。'
                : '后端提交与成功交付分别计数。比较实际节省的前向时间和暴露的读取时间。'}
      </Explain>
      <h3>首 token 的时间预算 · 串行估算</h3>
      <div className="kv-grid kv-axes">
        <Scale label="每位置前向成本" min={1} max={100} value={us} change={cost} unit=" μs" />
        <Scale
          label="后端带宽"
          min={1}
          max={100}
          value={lab.io.bandwidth}
          change={(bandwidth) => lab.tune({ bandwidth })}
          unit=" GiB/s"
        />
        <Scale label="排队耗时" max={50} value={queue} change={delay} unit=" ms" />
      </div>
      {[[v.fixed, 0, 0, 0, v.cold - v.fixed], durations].map((row, i) => (
        <div key={i} className="kv-cost">
          <div className="kv-row">
            <span>{i ? '当前路径' : '全冷重算'}</span>
            <code>{fmt(i ? v.total : v.cold)} ms</code>
          </div>
          <div>
            {row.map((n, j) => (
              <span
                key={j}
                title={phases[j] + ' ' + fmt(n) + ' ms'}
                style={{ width: (n / span) * 100 + '%' }}
              />
            ))}
          </div>
        </div>
      ))}
      <div className="kv-cost-legend">
        {phases.map((label, i) => (
          <span key={label}>
            {label} {fmt(durations[i])} ms
          </span>
        ))}
      </div>
      <Explain>
        {Math.abs(v.cold - v.total) < 1e-6
          ? '两条路径持平。'
          : v.cold > v.total
            ? '预计节省 ' + fmt(v.cold - v.total) + ' ms。'
            : '预计多花 ' + fmt(v.total - v.cold) + ' ms。'}
        {v.threshold !== null && external
          ? ' 单位置前向成本达到 ' + fmt(v.threshold) + ' μs 时，复用正好抵消传输开销。'
          : ''}{' '}
        假设每批提交 0.1 ms、H2D 32 GiB/s、采样 1
        ms。排队和采样对两条路径相同。失败示例假设已付出全部传输成本。未模拟并行争用与计算重叠。
      </Explain>
      <Jump lab={lab} id="critical">
        进入关键路径实验
      </Jump>
    </Bench>
  )
}
export function Integrity({ lab, id }: PanelProps) {
  switch (id) {
    case 26:
      return <Commit />
    case 27:
      return <Rollback />
    case 28:
      return <Compatibility lab={lab} />
    case 29:
      return <Attempts lab={lab} multi />
    case 30:
      return (
        <>
          <Accounting lab={lab} />
          <CounterProbe />
        </>
      )
  }
}
