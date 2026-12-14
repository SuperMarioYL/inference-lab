import { useState } from 'react'
import { TensorLens } from './TensorLens'
import {
  Bench,
  Block,
  Axes,
  Metrics,
  Part,
  Pick,
  Inline,
  Mode,
  PackingChoice,
  OrderChoice,
  Eq,
  Explain,
  Jump,
  Switcher,
  Scale,
} from './Elements'
import type { PanelProps } from './Models'
import type { Studio } from './useAtlas'
import {
  bytes,
  fmt,
  seq,
  hex,
  packings,
  normalizeSelection,
  address,
  initialSelection,
  decodeAddress,
  tpOptions,
} from './address'

export function TensorBand({ lab }: { lab: Studio }) {
  const { s, a, choose } = lab
  const plane = s.kind === 'kv-first'
  const pageCount = Math.min(8, a.rows)
  const low = Math.max(0, Math.min(a.rows - pageCount, s.page - 3))
  const cells = seq(pageCount * a.parts.length)
  return (
    <div className="kv-memory">
      <div className="kv-row">
        <span>当前层的后备分配 · 按地址升序</span>
        <code>
          P{low} … P{low + pageCount - 1} / {a.rows} 页
        </code>
      </div>
      <div className="kv-memory-band">
        {cells.map((i) => {
          const page = low + (plane ? i % pageCount : Math.floor(i / a.parts.length))
          const part = plane ? Math.floor(i / pageCount) : i % a.parts.length
          const component = a.parts[part]
          const selected = part === s.part && page === s.page
          const inside = page === s.page && (part === s.part || s.kind === 'fused')
          return (
            <button
              key={i}
              style={{ flex: component.bytes }}
              aria-pressed={selected}
              className={inside ? 'marked' : part === s.part ? 'related' : ''}
              aria-label={`查看 ${component.name} 页 ${page}`}
              title={`${component.name} · P${page} · ${bytes(component.bytes)}`}
              onClick={() => choose({ part, page })}
            >
              <span>
                {component.name[0]}
                {page}
              </span>
              {selected && <i style={{ left: (100 * a.inner) / component.bytes + '%' }} />}
            </button>
          )
        })}
      </div>
      <div className="kv-row">
        <small>色块宽度按字节数分配，橙线定位标量。单击分量切换目标页。</small>
        <code>+{fmt(a.allocationOffset)} B</code>
      </div>
    </div>
  )
}

function Addresses({ lab, id }: PanelProps) {
  const { a, s, choose } = lab
  const [bad, setBad] = useState(false)
  const [hole, setHole] = useState(false)
  const width = a.part.width
  const logical = [s.block, a.heads, width]
  const strides = [a.tokenStride, a.headStride, 1]
  const start = s.kind === 'fused' ? 'KV[0]' : a.part.name + '[0]'
  const used = bad ? a.copySize : a.blockStride
  const relative = used * s.page + a.localOffset
  const delta = a.deviceOffset - relative
  const wrong = delta !== 0
  const compare = address({ ...s, order: s.order === 'NHD' ? 'HND' : 'NHD' })
  const wrongRead = decodeAddress(compare, a.fileOffset)
  function preset() {
    choose({ ...initialSelection, kind: 'split-view' })
    setBad(true)
    setHole(false)
  }
  return (
    <>
      <Bench
        title={
          id === 13
            ? '同一坐标，两种连续次序'
            : id === 11
              ? '保持逻辑张量不变，改变视图'
              : '本页到底要跳过多少字节？'
        }
        actions={<Part lab={lab} />}
      >
        <Inline>
          <PackingChoice lab={lab} />
          <OrderChoice lab={lab} />
          <Block lab={lab} />
          <Mode lab={lab} />
        </Inline>
        {id === 13 ? <TensorLens lab={lab} /> : <TensorBand lab={lab} />}
        <Axes lab={lab} />
        <Metrics
          items={[
            ['每次复制', bytes(a.copySize)],
            ['跨页步长', bytes(a.blockStride)],
            ['视图覆盖跨度', bytes(a.viewSpan)],
            ['设备相对地址', '+' + fmt(a.deviceOffset) + ' B'],
          ]}
        />
        <Eq>
          {start} + {s.page} × {fmt(a.blockStride)} +{' '}
          {a.localOffset !== a.inner ? fmt(a.partStart) + ' + ' : ''}
          {fmt(a.inner)} = {start} + {fmt(a.deviceOffset)} B
        </Eq>
        <p>
          以 {start} 为起点。该视图从本层分配的 +{fmt(a.componentBase)} B 开始，跨度 = ({a.rows} − 1) ×
          block_stride + copy_size。当前坐标在本层后备分配的第 {fmt(a.allocationOffset)} 字节，从 0 计。
        </p>
        {id === 11 && (
          <>
            <div className="kv-table">
              <table>
                <thead>
                  <tr>
                    <th>组织</th>
                    <th>逻辑 shape</th>
                    <th>stride · 元素</th>
                    <th>分量 / 页</th>
                  </tr>
                </thead>
                <tbody>
                  {(a.profile.arch === 'GQA' ? Object.keys(packings) : ['kv-first']).map((k) => {
                    const g = address(normalizeSelection({ ...s, kind: k as keyof typeof packings }))
                    const fused = g.s.kind === 'fused'
                    return (
                      <tr key={k} className={s.kind === k ? 'is-selected' : ''}>
                        <td>{a.profile.arch === 'GQA' ? packings[g.s.kind] : '独立分量'}</td>
                        <td>
                          [{a.rows}, {fused ? '2, ' : ''}
                          {logical.join(', ')}]
                        </td>
                        <td>
                          [{g.blockStride / 2}, {fused ? g.part.bytes / 2 + ', ' : ''}
                          {strides.join(', ')}]
                        </td>
                        <td>{g.nSegments}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Switcher label="给页内每个标量插入一个等宽空洞" state={hole} click={() => setHole(!hole)} />
            <Explain>
              {hole
                ? '最内维 stride 从 1 变为 2，单个连续拷贝不能表示页内跳孔。此反例在 _tensor_infos 的稠密性检查处被拒绝，主追踪仍保持有效布局。'
                : '表格按逻辑 [P,(K/V),N,H,D] 书写。HND 会交换物理次序但仍能给出同形的稠密视图。页与页之间允许留空，只要跨度足够。'}
            </Explain>
          </>
        )}
        {id === 12 && (
          <>
            <div className="kv-row">
              <Switcher label="错误地按 copy_size 跨页" state={bad} click={() => setBad(!bad)} />
              <button className="kv-text" onClick={preset}>
                载入交错反例
              </button>
            </div>
            <Explain>
              {wrong
                ? `错误地址为 ${start} + ${fmt(relative)} B，比正确位置少 ${fmt(delta)} B。页内完全连续也无法消除两页间隔着的另一个分量。`
                : bad
                  ? '本例恰好没有暴露错误。切换到交错双视图并让 p 大于 0。'
                  : '把 K 和 V 拆成两个 view 后，单次复制长度可以远小于相邻两页的起点间距。打开反例观察偏移。'}
            </Explain>
          </>
        )}
        {id === 13 && (
          <>
            <Eq>
              {s.order}　行内 = ({s.slot} × {fmt(a.tokenStride)} + {s.head} × {a.headStride} + {s.dim}) × 2
              = {fmt(a.inner)} B
            </Eq>
            {a.heads > 1 ? (
              <Explain>
                同一个文件偏移 {fmt(a.fileOffset)} B 按 {compare.s.order} 解释会得到{' '}
                {wrongRead.kind === 'value'
                  ? `s=${wrongRead.coord.slot}，h=${wrongRead.coord.head}，d=${wrongRead.coord.dim}`
                  : '非元素'}
                。保持原坐标则应移至 {fmt(compare.fileOffset)} B，相差{' '}
                {fmt(Math.abs(compare.fileOffset - a.fileOffset))} B。
                {a.inner === compare.inner ? '这个坐标碰巧相同，不能由单点证明兼容。' : ''}
              </Explain>
            ) : (
              <Explain>
                本地仅有 1 个头，两种排列等价。
                <button className="kv-text" onClick={() => choose(initialSelection)}>
                  试用 8 头 GQA
                </button>
              </Explain>
            )}
          </>
        )}
        <Jump lab={lab} id={17}>
          在文件中定位 {hex(a.fileOffset, 8)}
        </Jump>
      </Bench>
    </>
  )
}

export function SegmentsView({ lab }: { lab: Studio }) {
  const { a, s, choose } = lab
  const [irregular, setIrregular] = useState(false)
  return (
    <Bench title="地址矩阵如何变成 Store 请求" actions={<Mode lab={lab} />}>
      <Inline>
        <PackingChoice lab={lab} />
        <Block lab={lab} />
      </Inline>
      <TensorBand lab={lab} />
      <div className="kv-flow">
        <span>
          <small>extract_block_addrs</small>[{a.shape.join(', ')}]
        </span>
        <span>
          <small>每次地址数</small>
          {a.realSegments / a.shardCount}
        </span>
        <span>
          <small>分片索引</small>
          {a.shardIndex}
        </span>
        <span>
          <small>段索引</small>
          {a.segmentIndex}
        </span>
      </div>
      <div
        className="kv-segment-grid"
        style={{ gridTemplateColumns: `repeat(${Math.min(8, a.profile.layers)},minmax(0,1fr))` }}
      >
        {seq(a.profile.layers).map((i) => (
          <button
            className="kv-mini"
            key={i}
            aria-pressed={s.layer === i}
            onClick={() => choose({ layer: i })}
          >
            <b>L{i}</b>
            <div>
              {seq(a.nSegments).map((j) => (
                <i key={j} className={j === s.part || a.nSegments === 1 ? 'active' : ''} />
              ))}
              {irregular && i === 1 && <i className="extra" />}
            </div>
          </button>
        ))}
      </div>
      <p>
        {a.perLayer
          ? '列表示同一层的多个分量。每层单独提交，层号决定此处的分片索引。'
          : '每层的真实地址列按层摊平，单块进入同一份传输描述。'}{' '}
        这里没有 PP 和 DCP。PP 中全局层号和本地行号须分开。
      </p>
      <Switcher label="只给 L1 增加一列索引" state={irregular} click={() => setIrregular(!irregular)} />
      {irregular && (
        <Explain>
          反例含 {a.realSegments + 1} 个真实段。Direct 仍可摊平。通用逐层路径不能把此不等长矩阵传给
          Store。应检查专用布局或关闭逐层模式。主追踪对象不加入假列。
        </Explain>
      )}
      <Jump lab={lab} id={19}>
        查看共享索引的空槽处理
      </Jump>
    </Bench>
  )
}

function ParallelAddresses({ lab }: { lab: Studio }) {
  const { s, choose, a } = lab
  const [pp, stage] = useState(2),
    [dcp, scale] = useState(2),
    [start, setStart] = useState(3)
  const chunk = Math.ceil(a.profile.layers / pp)
  const ppId = Math.floor(s.layer / chunk)
  const row = s.layer - ppId * chunk
  const owner = seq(12).map((i) => (i + start) % s.tp)
  return (
    <Bench
      title="三个独立的映射"
      caption="PP 使用均匀分段、末段可短的示例。DCP 只演示按 shape 推断的连续复制行。TP 展示 MLA 的写入轮转。三个对照不改变原始文件的布局。"
    >
      <Inline>
        <Pick label="PP" selected={pp} options={[1, 2, 4, 8]} change={stage} />
        <Pick label="DCP" selected={dcp} options={[1, 2, 4, 8]} change={scale} />
        <Pick label="TP" selected={s.tp} options={tpOptions} change={(tp) => choose({ tp })} />
        <Pick label="Rank" options={seq(s.tp)} selected={s.rank} change={(rank) => choose({ rank })} />
      </Inline>
      <div className="kv-dual">
        <Scale
          label="全局层号"
          max={a.profile.layers - 1}
          value={s.layer}
          change={(layer) => choose({ layer })}
        />
        <Scale label="首个保存块的逻辑位置" max={31} value={start} change={setStart} />
      </div>
      <Eq>
        PP{ppId} · local_row = {s.layer} − {ppId * chunk} = {row}
        <br />
        DCP · replicated rows = [{s.page * dcp}, {(s.page + 1) * dcp})
      </Eq>
      <p>
        当物理行数为页数 × DCP 且复制行稠密，示例段 {bytes(a.copySize)} 扩为 {bytes(dcp * a.copySize)}
        。分片张量仍是一行。不能直接给所有列乘 DCP。
      </p>
      <div className="kv-cells">
        {owner.map((r, i) => (
          <button key={i} aria-pressed={r === s.rank} onClick={() => choose({ rank: r })}>
            B{start + i}
            <small>R{r}</small>
          </button>
        ))}
      </div>
      <Explain>
        MLA 的归属按绝对块位置取模。分批保存也不能把新批次的第一个块重新编号为 0。当前 Rank {s.rank}{' '}
        的首个相对下标是 {(s.rank - (start % s.tp) + s.tp) % s.tp}。
      </Explain>
    </Bench>
  )
}

export function MemoryTools({ lab, id }: PanelProps) {
  if (id === 14) return <SegmentsView lab={lab} />
  if (id === 15) return <ParallelAddresses lab={lab} />
  return <Addresses lab={lab} id={id} />
}
