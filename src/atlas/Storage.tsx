import { useState } from 'react'
import {
  Bench,
  Explain,
  Eq,
  Inline,
  Jump,
  Mode,
  Metrics,
  Pick as Field,
  Scale,
  Segments,
  Sources,
} from './Elements'
import { BFloatProbe, RawFile } from './RawFile'
import { Ghost, type PanelProps } from './Models'
import { align, bf16String, bytes, fmt, hex, KiB, seq } from './address'
import hybrid from './evidence/hybrid.json'
import native from './evidence/native.json'

function KeyChain({ lab }: Pick<PanelProps, 'lab'>) {
  const [edit, change] = useState(5),
    [rank, select] = useState(0),
    [dir, setDir] = useState(2)
  const [i, inspect] = useState(1)
  const mode = lab.s.mode.toLowerCase()
  function chain(x: number, r: number, m: string) {
    return hybrid.chains.find((item) => item.rank === r && item.edit === x && item.mode === m)!.keys
  }
  const keys = chain(edit, rank, mode)
  const previous = chain(-1, rank, mode)
  const other = chain(edit, rank, mode === 'direct' ? 'layerwise' : 'direct')
  const object = keys[i]
  const path = (dir ? object.slice(0, dir) : 'data') + '/' + object
  return (
    <Bench
      title="从父块到 16 字节内容标识"
      caption="使用实际 RequestHasher，固定教学命名空间 inference-lab，纯 ID 输入，每块 4 个位置，无额外语义。模式和 rank 是注入命名空间的两个变量。目录按文件名的十六进制字符分桶。"
    >
      <Inline>
        <Mode lab={lab} />
        <Segments label="示例 Rank" items={[0, 1]} value={rank} change={select} names={(v) => 'R' + v} />
        <Field
          label="改动位置"
          selected={edit}
          options={[-1, 5, 9, 16]}
          change={change}
          names={(i) => (i < 0 ? '不修改' : '第 ' + (i + 1) + ' 个')}
        />
        <Field label="目录前缀长度" selected={dir} options={[0, 1, 2]} change={setDir} />
      </Inline>
      <div className="kv-table">
        <table>
          <thead>
            <tr>
              <th>选择块</th>
              <th>父键前缀</th>
              <th>当前 BlockId</th>
              <th>另一模式</th>
              <th>相对原句</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((id, k) => (
              <tr key={id} className={k === i ? 'is-selected' : ''}>
                <td>
                  <button className="kv-text" onClick={() => inspect(k)}>
                    B{k} ↗
                  </button>
                </td>
                <td>{k ? keys[k - 1].slice(0, 8) : 'SEED'}</td>
                <td>{id}</td>
                <td>{other[k].slice(0, 8)}…</td>
                <td>
                  {previous[k] === id ? '相同' : k === Math.floor(edit / 4) ? '内容变更' : '父键变更'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Eq>
        临时　{path}.tmp
        <br />
        归档　{path}
      </Eq>
      <Explain>
        第 17
        个位置属于不完整尾块，修改它不会改变已生成的四个完整键。切换传输方式则改变本例所有块的种子。实际
        build_kv_hash_meta 还纳入模型目录名、dtype、并行信息和布局实现摘要。请另行隔离权重和 tokenizer
        版本。
      </Explain>
      <Jump lab={lab} id={26}>
        追踪 .tmp 何时可以发布
      </Jump>
    </Bench>
  )
}

function Alignment({ lab }: Pick<PanelProps, 'lab'>) {
  const [payload, setPayload] = useState(18),
    [count, setCount] = useState(32)
  const logical = payload * KiB * count
  const direct = align(logical),
    layer = align(payload * KiB) * count
  return (
    <>
      <Bench
        title="每片独立补齐到 4 KiB"
        caption="改变单层字节数或层数，观察两个取整顺序何时等价。这个算例只检查 Store 几何。"
      >
        <div className="kv-dual">
          <Scale label="单层有效载荷" min={1} max={72} value={payload} change={setPayload} unit=" KiB" />
          <Scale label="层数" min={1} max={96} value={count} change={setCount} />
        </div>
        <div className="kv-allocation">
          {[
            ['Direct', 1, direct],
            ['Layerwise', count, layer],
          ].map(([name, n, total]) => (
            <div key={name}>
              <span>{name}</span>
              <div style={{ background: 'none' }}>
                {seq(+n).map((i) => (
                  <div key={i} className="kv-pad-box" style={{ width: (+total / layer / +n) * 100 + '%' }}>
                    <b style={{ width: (logical / +total) * 100 + '%' }} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <Metrics
          items={[
            ['真实分量', bytes(logical)],
            ['整块对齐', bytes(direct)],
            ['逐层对齐', bytes(layer)],
            ['差额', bytes(layer - direct)],
          ]}
        />
        <Eq>
          {count} × align({payload} KiB) − align({count} × {payload} KiB) = {fmt(layer - direct)} B
        </Eq>
        <Explain>
          逐层布局相对有效载荷多 {fmt(100 * (layer / logical - 1))}%。斜纹只占存储空间，不应作为 K/V
          数值解码。每片大小本身对齐时，两种组织的文件跨度相等。
        </Explain>
        <button
          className="kv-text"
          onClick={() => {
            setPayload(18)
            setCount(32)
            lab.choose({ model: 'narrow', tp: 1, block: 16, mode: 'Layerwise' })
            lab.goto(17)
          }}
        >
          用 18 KiB 算例在文件中反查补齐字节 →
        </button>
      </Bench>
      <Bench title="当前追踪对象" actions={<Mode lab={lab} />}>
        <Eq>
          {lab.a.shardCount} × align({fmt(lab.a.logicalShard)} B) = {fmt(lab.a.objectSize)} B
        </Eq>
      </Bench>
    </>
  )
}
function Codec() {
  const [id, set] = useState(1),
    [i, pick] = useState(0)
  const c = native.codec[id]
  const compressed = c.encoding === 'Tunstall'
  const labels = ['8 KiB · 小分片', '512 KiB · 窄指数', '512 KiB · 宽指数']
  return (
    <>
      <Bench
        title="相同压缩比，不同位模式"
        caption="来自本机编译的 UCM C++ 编解码器回放。两个 512 KiB 样本使用完全相同的符号与尾数生成序列，只修改指数分布。"
      >
        <Segments label="编码样本" items={[0, 1, 2]} names={(k) => labels[k]} value={id} change={set} />
        <Metrics
          items={[
            ['存储编码', c.encoding],
            ['写入载荷', bytes(c.count)],
            ['变化的值', fmt(c.changed) + ' / ' + fmt(c.count)],
            ['最大相对误差', fmt(c.maxRel * 100) + '%'],
          ]}
        />
        <div className="kv-byte-strip">
          <span>输入</span>
          <div>
            {c.input.map((v, j) => (
              <button key={j} aria-pressed={j === i} onClick={() => pick(j)}>
                {hex(v, 4)}
              </button>
            ))}
          </div>
        </div>
        <div className="kv-byte-strip">
          <span>输出</span>
          <div>
            {c.restored.map((v, j) => (
              <button key={j} aria-pressed={j === i} onClick={() => pick(j)}>
                {hex(v, 4)}
              </button>
            ))}
          </div>
        </div>
        <Eq>
          前 16 项 · 序号 {i}　{bf16String(c.input[i])} → {bf16String(c.restored[i])}
        </Eq>
        <p>压缩流首 16 字节</p>
        <code>{c.output.map((b) => hex(b)).join(' ')}</code>
        <p>从压缩流中点起的 16 字节</p>
        <code>{c.middle.map((b) => hex(b)).join(' ')}</code>
        <Explain>
          {compressed
            ? '压缩区前半段存交排后的符号与截断尾数，后半段以 01 开始，包含 Tunstall 指数流。剩余预算可以保留一部分额外尾数位。'
            : '这个样本走 FP8-like 回退。' +
              (c.count < 16384 ? '输入少于 16,384 个 BF16 元素。' : '指数流未能按预算编码。') +
              '该 8 位格式按此实现解释，不能直接当标准 FP8 解码。'}{' '}
          误差来自合成输入，不能据此推断任务精度。原始文件查看器不接受压缩格式。
        </Explain>
        <Sources ids={['chunks', 'compressRead']} />
      </Bench>
      <BFloatProbe />
    </>
  )
}

export function StorageTools({ lab, id }: PanelProps) {
  switch (id) {
    case 16:
      return <KeyChain lab={lab} />
    case 17:
      return <RawFile lab={lab} />
    case 18:
      return <Alignment lab={lab} />
    case 19:
      return <Ghost padding />
    case 20:
      return <Codec />
  }
}
