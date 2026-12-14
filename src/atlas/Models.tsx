import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Studio } from './useAtlas'
import {
  Bench,
  Block,
  Pick,
  Scale,
  Inline,
  ModelChoice,
  Segments,
  Jump,
  Explain,
  Eq,
  Metrics,
  Sources,
  Part,
  Switcher as Switch,
} from './Elements'
import { ghostSlots, hybridCapacity, signature, packedFormats, packedTransfer } from './planning'
import { address, bytes, fmt, seq, normalizeSelection, tpOptions } from './address'

export type PanelProps = { lab: Studio; id: number }

function CoreShape({ lab }: { lab: Studio }) {
  const { a, s, choose } = lab
  return (
    <Bench title="逐层拆开这一份缓存" actions={<Part lab={lab} />}>
      <Inline>
        <ModelChoice lab={lab} />
        <Block lab={lab} />
        <Pick label="TP" selected={s.tp} options={tpOptions} change={(tp) => choose({ tp })} />
        <Pick label="Rank" selected={s.rank} options={seq(s.tp)} change={(rank) => choose({ rank })} />
      </Inline>
      <div className="kv-die">
        <div
          className="kv-layer-map"
          aria-label="选中第几层"
          style={{
            gridTemplateColumns:
              'repeat(' + Math.min(a.profile.layers > 64 ? 12 : 8, a.profile.layers) + ',minmax(0,1fr))',
          }}
        >
          {seq(a.profile.layers).map((layer) => (
            <button
              key={layer}
              title={`L${layer} · ${bytes(a.pageBytes)}`}
              aria-pressed={s.layer === layer}
              aria-label={'模型层 L' + layer}
              onClick={() => choose({ layer })}
            >
              <span>{layer}</span>
              <span>
                {a.parts.map((p) => (
                  <i key={p.name} style={{ flex: p.bytes }} />
                ))}
              </span>
            </button>
          ))}
        </div>
        <div>
          <h3>
            Rank {s.rank}　/　L{s.layer} · 单页
          </h3>
          <div className="kv-partband">
            {a.parts.map((p, i) => (
              <button
                key={p.name}
                style={{ flex: p.bytes }}
                title={p.name}
                aria-pressed={i === s.part}
                onClick={() => choose({ part: i })}
              >
                {p.name}
              </button>
            ))}
          </div>
          {a.parts.map((p, i) => (
            <button
              key={p.name}
              className="kv-line"
              aria-pressed={i === s.part}
              onClick={() => choose({ part: i })}
            >
              <b>{p.name}</b>
              <span>
                {s.block} × {a.heads} × {p.width} × 2 B
              </span>
              <strong>{bytes(p.bytes)}</strong>
            </button>
          ))}
          <p>{a.profile.comment}</p>
          <Eq>
            {fmt(a.pageBytes)} B × {a.profile.layers} 层 = {fmt(a.payload)} B / 本地块
          </Eq>
        </div>
      </div>
      <Jump lab={lab} id={6}>
        下一站，检查所在组和页规格
      </Jump>
    </Bench>
  )
}

function ParallelHeads({ lab }: { lab: Studio }) {
  const { a, s, choose } = lab
  const [length, setLength] = useState(128)
  const local = a.entrySize * length * 1024
  return (
    <>
      <Bench
        title="把每个 KV 头放到对应的 rank"
        caption="在同一副本内改变 TP。下图只计算当前序列所有层的有效数据，未计入 allocator 填充或额外状态。"
      >
        <Inline>
          <ModelChoice lab={lab} />
          <Segments
            label="并行度"
            items={tpOptions}
            value={s.tp}
            change={(tp) => choose({ tp })}
            names={(n) => 'TP ' + n}
          />
        </Inline>
        <div className="kv-ranks" aria-label="头分布">
          {seq(s.tp).map((r) => (
            <button
              key={r}
              className={s.tp === 2 ? 'half' : ''}
              style={{ '--count': a.heads } as React.CSSProperties}
              aria-label={'查看 Rank ' + r}
              aria-pressed={s.rank === r}
              onClick={() => choose({ rank: r })}
            >
              <small>R{r}</small>
              {seq(a.heads).map((h) => (
                <i
                  key={h}
                  style={{ '--head': Math.floor(r / a.replicas) * a.heads + h } as React.CSSProperties}
                >
                  {a.profile.arch === 'GQA' ? 'H' + (Math.floor(r / a.replicas) * a.heads + h) : 'C'}
                </i>
              ))}
            </button>
          ))}
        </div>
        <Scale label="序列长度" min={1} max={256} value={length} unit=" K" change={setLength} />
        <Metrics
          items={[
            ['本地 KV 头', a.heads, a.profile.arch === 'GQA' ? '按全局头编号' : 'C 表示共享潜状态'],
            ['单卡有效数据', bytes(local)],
            ['TP 合计驻留', bytes(local * s.tp)],
            ['消除副本后', bytes((local * s.tp) / a.replicas), a.replicas + ' 份副本 / 头'],
          ]}
        />
        <Explain>
          {a.profile.arch === 'GQA'
            ? s.tp < a.profile.heads
              ? `当前把 ${a.profile.heads} 个 KV 头切到 ${s.tp} 个 rank。加倍 TP 至 ${s.tp * 2}，单卡的 KV 头数仍可以减半。`
              : `每卡已经只剩一个 KV 头。TP 超过 ${a.profile.heads} 后，头副本数增加，单卡 KV 容量不再下降。此处 R${s.rank} 持有 H${a.globalHead}。`
            : '本例的潜状态在各 TP rank 共享，不能按 TP 再除一次。持有副本不代表所有 rank 都写同一块。'}
        </Explain>
      </Bench>
      <CoreShape lab={lab} />
    </>
  )
}
function Latent({ lab }: { lab: Studio }) {
  const { s } = lab
  const [preset, set] = useState<'mla' | 'dsa'>(s.model === 'dsa' ? 'dsa' : 'mla')
  const ref = address(normalizeSelection({ ...s, model: preset }))
  const m = address(normalizeSelection({ ...s, model: 'gqa' }))
  const total = Math.max(ref.pageBytes, m.pageBytes)
  return (
    <>
      <Bench
        title="固定每页 token 数，只比较一层"
        actions={
          <Segments
            label="压缩结构"
            items={['mla', 'dsa'] as const}
            value={preset}
            change={set}
            names={(p) => (p === 'mla' ? 'V3 · MLA' : 'V3.2 · DSA')}
          />
        }
      >
        <Inline>
          <Block lab={lab} />
          <Pick label="TP" selected={s.tp} options={tpOptions} change={(tp) => lab.choose({ tp })} />
        </Inline>
        {[m, ref].map((ex) => (
          <div className="kv-compare" key={ex.s.model}>
            <div className="kv-row">
              <span>{ex.profile.name}</span>
              <b>{bytes(ex.pageBytes)}</b>
            </div>
            <div className="kv-band">
              <div style={{ width: (100 * ex.pageBytes) / total + '%' }}>
                {ex.parts.map((p) => (
                  <i key={p.name} style={{ flex: p.bytes }} title={p.name} />
                ))}
              </div>
            </div>
            <code>{ex.parts.map((p) => p.name + ' ' + bytes(p.bytes)).join('　+　')}</code>
          </div>
        ))}
        <Explain>
          在 TP {s.tp} 下，{ref.profile.arch} 的单卡单层有效页大小是对照 GQA 的{' '}
          {fmt(ref.pageBytes / m.pageBytes)} 倍。这里只比较存储几何，模型层数、头数和推理质量没有被配平。
        </Explain>
        <button className="kv-text" onClick={() => lab.choose({ model: preset, part: 0 })}>
          按这个模型继续追踪 <ArrowRight />
        </button>
      </Bench>
      <CoreShape lab={lab} />
    </>
  )
}

export function Ghost({ padding = false }: { padding?: boolean }) {
  const [dcp, setDcp] = useState(1),
    [index, setIndex] = useState(!padding),
    [scale, setScale] = useState(true)
  const g = ghostSlots(dcp, index, scale)
  return (
    <Bench
      title={padding ? '缺失的分量仍占多少空间？' : '同一组槽位，两种共享关系'}
      caption="独立的 SFA 分离视图算例。128 个位置，主缓存用 BF16，索引按 128 维 BF16 计。可加一个假设的逐位置 FP32 scale 槽。这里的 DCP 只放大标明复制的分量。"
    >
      <Inline>
        <Switch label="本层有独立索引" state={index} click={() => setIndex(!index)} />
        <Switch label="保留 scale 槽" state={scale} click={() => setScale(!scale)} />
        <Pick label="DCP" options={[1, 2, 4, 8]} selected={dcp} change={setDcp} />
      </Inline>
      <div className="kv-band kv-big">
        <div>
          {g.entries.map((e) => (
            <i
              className={e.real ? '' : 'void'}
              key={e.name}
              style={{ flex: e.length }}
              title={e.name + ' @ ' + e.offset}
            />
          ))}
          {g.physical > g.span && <i className="pad" style={{ flex: g.physical - g.span }} />}
        </div>
      </div>
      <div className="kv-table">
        <table>
          <thead>
            <tr>
              <th>槽位</th>
              <th>源地址</th>
              <th>拷贝</th>
              <th>主机起点</th>
              <th>下一起点</th>
            </tr>
          </thead>
          <tbody>
            {g.entries.map((e) => (
              <tr key={e.name}>
                <td>{e.name}</td>
                <td>{e.real ? '有效指针' : 'nullptr'}</td>
                <td>{bytes(e.real ? e.length : 0)}</td>
                <td>{fmt(e.offset)}</td>
                <td>{fmt(e.offset + e.length)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Metrics
        items={[
          ['真实拷贝', bytes(g.copied)],
          ['空槽宽度', bytes(g.span - g.copied)],
          ['末尾对齐', bytes(g.physical - g.span)],
          ['物理分片', bytes(g.physical)],
        ]}
      />
      <Explain>
        空指针让拷贝跳过该槽，主机游标仍按槽长递增。空槽中的字节值不能由指针推断。
        {!scale && dcp === 1
          ? '当前三列宽度对应仓库 SharedIndexer 的 Ascend 测试。'
          : '关闭 scale 并设 DCP=1，可还原测试里的三列槽长。'}
      </Explain>
      <Sources ids={['indexer', 'slot', 'stream']} />
    </Bench>
  )
}
function PackedPages() {
  const [format, setFormat] = useState(0)
  const [half, setHalf] = useState(1)
  const { value, scale } = packedFormats[format]
  const { rows, segments } = packedTransfer(format, half)
  return (
    <Bench
      title="只搬半页，scale 从哪里开始？"
      caption="对照支持部分传输的独立 packed 算例。逻辑页长 64，L0 有 64 行状态，L1 有 32 行。两个页都留出 128 B 额外步长。这些是仓库 CPU 测试条件。"
    >
      <Inline>
        <Pick
          label="格式"
          options={seq(packedFormats.length)}
          selected={format}
          change={setFormat}
          names={(i) => packedFormats[i].name}
        />
        <Segments
          label="传输范围"
          items={[0, 1]}
          names={(i) => (i ? '后 32 个位置' : '前 32 个位置')}
          value={half}
          change={setHalf}
        />
      </Inline>
      <p>
        每行数值 {value} B，scale {scale} B。页内先排整块数值，再排整块
        scale。橙色和青色区间需要一起复制。点击任一半改变范围。
      </p>
      {rows.map((r, i) => (
        <div key={i} className="kv-packed">
          <div className="kv-row">
            <b>
              L{i}　{r.states / 2} 行
            </b>
            <small>
              页内有效 {fmt(r.page)} B　·　页步长 {fmt(r.stride)} B
            </small>
          </div>
          <div>
            {[r.values, r.values, r.scales, r.scales].map((length, j) => (
              <button
                key={j}
                aria-label={'L' + i + (j < 2 ? ' 数值 ' : ' scale ') + (j % 2 ? '后半' : '前半')}
                aria-pressed={half === j % 2}
                style={{ flex: length }}
                onClick={() => setHalf(j % 2)}
                title={fmt(length) + ' B'}
              />
            ))}
            <i className="void" style={{ flex: 128 }} />
          </div>
          <code>
            value [{fmt(r.valueStart)}, {fmt(r.valueStart + r.values)})　scale [{fmt(r.scaleStart)},{' '}
            {fmt(r.scaleStart + r.scales)})
          </code>
        </div>
      ))}
      <Eq>
        segment_tensor_size_list = [{segments.join(', ')}] B　·　合计{' '}
        {fmt(segments.reduce((n, v) => n + v, 0))} B
      </Eq>
      <Explain>
        {half
          ? '后半从整块数值区的中点开始。将页宽直接除以二会错过起点，并覆盖不应修改的 scale。'
          : '前半从页首开始，但第一个 scale 位于整块数值之后。一次拷贝半页会夹带另一半数值。'}{' '}
        区间相对各自的物理页起点。测试向目标缓冲写入选区后逐字节核对未选中的半页与 128 B 尾段。
      </Explain>
      <Sources ids={['v4pack', 'v4cpu']} />
    </Bench>
  )
}

function WindowBudget({ lab }: { lab: Studio }) {
  const [window, setWindow] = useState(2),
    [layer, setLayer] = useState(1)
  const [windowSize, resize] = useState(256)
  const sizes = signature(window ? Math.ceil(windowSize / 128) : 0)
  const [factor, setFactor] = useState(4),
    [off, setOff] = useState(16)
  const row = Math.floor(off / factor)
  return (
    <>
      <Bench
        title="FA 文件固定，WA 有两种交接方式"
        caption="DeepSeek V4.1 的 Ascend 单测夹具，抽取两层、每页 256 KiB。不是整模容量。两层的 long KV 与 Indexer 已合到各自的整页里，别名视图不能重复相加。"
      >
        <Inline>
          <Segments
            label="窗口策略"
            items={[2, 0]}
            value={window}
            change={setWindow}
            names={(v) => (v ? '保存窗口' : '尾窗重放')}
          />
          <Segments label="层" items={[0, 1]} value={layer} change={setLayer} names={(n) => 'L' + n} />
        </Inline>
        {!!window && <Scale label="滑窗长度" min={1} max={256} value={windowSize} change={resize} />}
        <div className="kv-table">
          <table>
            <thead>
              <tr>
                <th>Group</th>
                <th>角色</th>
                <th>逻辑粒度</th>
                <th>保留尾段</th>
                <th>对象载荷</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>G0</td>
                <td>FA · long KV + Indexer</td>
                <td>128</td>
                <td>1 整块</td>
                <td>{bytes(sizes.fa)}</td>
              </tr>
              <tr>
                <td>G1</td>
                <td>环形状态</td>
                <td>32</td>
                <td>临时</td>
                <td>不进入文件</td>
              </tr>
              <tr>
                <td>G2</td>
                <td>WA · SWA</td>
                <td>128</td>
                <td>
                  {sizes.tailTokens} 位置 / {sizes.tailBlocks} 块
                </td>
                <td>{bytes(sizes.wa)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <Explain>
          当前 L{layer} 的 tokens_per_state = {layer + 1}，逻辑 128 个位置对应 {128 / (layer + 1)}{' '}
          行状态。按完整物理页传输时仍保留页宽。
          {window
            ? `滑窗长 ${windowSize}，整页向上取整至 ${sizes.tailTokens}。窗口从 128 增至 129 时，两层合计多存 512 KiB。`
            : '此处固定重放 256 个位置，G2 同 G1 标为临时组，不持久化 WA。重放长度未计入块对齐等额外影响。'}
        </Explain>
        <Sources ids={['v4example', 'replay', 'v4round']} />
      </Bench>
      <PackedPages />
      <Bench
        title="部分页路径的坐标换算"
        caption="单独考察允许部分传输的视图。上面的 whole-page 路径禁止非零起点。"
      >
        <Inline>
          <Pick label="每状态覆盖位置" selected={factor} options={[1, 2, 4, 8, 16]} change={setFactor} />
        </Inline>
        <Scale label="组内逻辑偏移" value={off} max={127} change={setOff} />
        <Eq>
          physical_row = floor({off} × {128 / factor} / 128) = {row}　→　+{fmt(row * 512)} B（行距 512 B）
        </Eq>
        <Sources ids={['segment']} />
        <Jump lab={lab} id={10} />
      </Bench>
    </>
  )
}
function StateCapacity({ lab }: { lab: Studio }) {
  const c = lab.scenario
  const [model, preset] = useState<'glm' | 'qwen'>(c.model === 'qwen' ? 'qwen' : 'glm')
  const [device, platform] = useState<'cuda' | 'npu'>(c.platform)
  const [spec, setSpec] = useState([0, 1, 3].includes(c.draft) ? c.draft : 0)
  const [tp, setTp] = useState(Math.min(8, c.tp)),
    [size, setSize] = useState(4),
    [length, setLength] = useState(16),
    [copies, setCopies] = useState(1)
  const g = hybridCapacity(model, device, tp, size, spec)
  const history = g.faPerToken * g.full * length * 1024
  const snapshots = (g.conv + g.recurrent) * g.linear * copies
  return (
    <>
      <Bench
        title="一个物理块 ID 覆盖多少字节？"
        caption="单 rank 容量算例。固定模型元数据，暂时拿掉规划后的张量描述符和组块长，让 UCM Lite 从配置反推块池宽度。"
      >
        <Inline>
          <Segments
            label="混合模型"
            items={['glm', 'qwen'] as const}
            value={model}
            change={preset}
            names={(v) => (v === 'glm' ? 'GLM-5.3-Flash' : 'Qwen3.8-27B')}
          />
          {model === 'glm' && (
            <Segments
              label="平台"
              items={['cuda', 'npu'] as const}
              value={device}
              change={platform}
              names={(v) => (v === 'cuda' ? 'CUDA' : 'Ascend')}
            />
          )}
          <Pick label="TP" options={[1, 2, 4, 8]} selected={tp} change={setTp} />
          <Pick
            label="状态精度"
            options={[4, 2]}
            selected={size}
            change={setSize}
            names={(v) => (v === 4 ? 'FP32' : 'BF16')}
          />
          <Pick label="投机位置数" options={[0, 1, 3]} selected={spec} change={setSpec} />
        </Inline>
        <div className="kv-capacity">
          <div className="kv-row">
            <b>
              主状态页　{g.mainCount} × {bytes(g.mainPage)}
            </b>
            <code>{fmt(g.mainCount * g.mainPage)} B</code>
          </div>
          <div className="kv-slotrow">
            {seq(g.mainCount).map((i) => (
              <span key={i}>{i}</span>
            ))}
          </div>
          {model === 'glm' && (
            <>
              <div className="kv-row">
                <b>
                  索引小页　{g.full} × {bytes(g.smallPage)}
                </b>
                <code>{fmt(g.smallPage * g.full)} B</code>
              </div>
              <div className="kv-slotrow small">
                {seq(g.full).map((i) => (
                  <span key={i}>{i}</span>
                ))}
              </div>
            </>
          )}
          <small>格子表示物理槽号，两排独立计数。单层状态可复用主槽的空间。</small>
        </div>
        <Metrics
          items={[
            ['卷积状态 / 层', bytes(g.conv)],
            ['递推状态 / 层', bytes(g.recurrent)],
            ['推导块长', fmt(g.tokens) + ' token'],
            ['块池宽度 / ID', bytes(g.total)],
          ]}
        />
        <Eq>
          conv = {g.history} × {fmt(g.convWidth)} × 2 B / {tp}　　state = {fmt(g.recurrent)} B<br />B ={' '}
          {g.kernel} × ⌈{fmt(g.recurrent + g.conv)} / ({g.kernel} × {fmt(g.faPerToken)})⌉ = {fmt(g.tokens)}
          <br />
          main = {fmt(g.tokens)} × {fmt(g.faPerToken)} B　·　主状态对齐余量 {fmt(g.unused)} B
          {model === 'glm' && (
            <>
              <br />
              index = ({fmt(g.tokens)} / 4) × {g.entryBytes} B = {fmt(g.smallPage)} B
            </>
          )}
        </Eq>
        <Explain>
          {model === 'glm'
            ? device === 'npu'
              ? '34 个线性层按三个组推导出 12 个主槽。索引每四个位置一项，每项 128 × 2 B。请求私有的尾环不参与跨请求前缀匹配。'
              : '主槽数取完整注意力层数。索引每项为 128 B 数值加 4 B 缩放因子。'
            : '本例没有独立索引页。完整注意力的 KV 头按 TP 分片，超过 4 卡后每卡至少保留一个头。'}
          {spec > 0 ? '投机开启后多计一层完整注意力，卷积历史也要容纳额外位置。' : ''}
          {g.verified ? ' 当前字节数与 UCM Lite 固定方法的回放值一致。' : ' 未匹配到回放值，请核对参数。'}
        </Explain>
        {size === 4 ? (
          <button
            className="kv-text"
            onClick={() =>
              lab.compare({
                model,
                platform: device,
                tp,
                draft: spec,
                deployment: tp > 1 && c.deployment === 'single' ? 'parallel' : c.deployment,
              })
            }
          >
            用当前模型、TP 和草稿长度生成对照 B →
          </button>
        ) : (
          <p>BF16 递推状态只作本地容量对照，主线的两个模型采用 FP32 递推状态。</p>
        )}
        <Jump lab={lab} id={8}>
          有规划描述符时，为什么改用另一种算法？
        </Jump>
      </Bench>
      <Bench
        title="历史长度和状态份数分开计"
        caption="只统计有效状态。这里不计补齐、临时缓冲及权重，不能把有效字节与上方块池宽度再相加。"
      >
        <div className="kv-dual">
          <Scale label="序列长度" min={1} max={128} unit=" K" value={length} change={setLength} />
          <Scale label="保留的状态快照" min={1} max={16} value={copies} change={setCopies} />
        </div>
        <Metrics
          items={[
            ['完整注意力 · ' + g.full + ' 层', bytes(history)],
            ['线性状态 · ' + g.linear + ' 层', bytes(snapshots)],
            ['索引条目有效载荷', bytes(((length * 1024) / 4) * g.entryBytes * g.full)],
          ]}
        />
        <p>
          把输入长度翻倍并保持快照份数不变。每份快照仍只需当前卷积和递推状态。要从某个快照恢复，还需检查该边界是否包含所有必要状态。
        </p>
        <Jump lab={lab} id={10} />
      </Bench>
    </>
  )
}
export function ModelTools({ lab, id }: PanelProps) {
  switch (id) {
    case 1:
      return <ParallelHeads lab={lab} />
    case 2:
      return <Latent lab={lab} />
    case 3:
      return <Ghost />
    case 4:
      return <WindowBudget lab={lab} />
    case 5:
      return <StateCapacity lab={lab} />
  }
}
