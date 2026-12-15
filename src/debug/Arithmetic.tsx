import { useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Code2 } from 'lucide-react'
import { bytes } from '../atlas/address'
import { type Linear } from '../flow/numerics'
import { type LayerData, numberText as fmt } from './lesson'
import { useClock, useWalkView } from './useWalk'
import { PageSlice } from './Hardware'

export function Variable({ name, children }: { name: string; children: React.ReactNode }) {
  const { symbol, bind, lesson } = useWalkView()
  const key = lesson.variables.some(([v]) => v === name) ? name : lesson.variables[0][0]
  return (
    <button
      className="dbg-variable"
      aria-pressed={symbol === key}
      onClick={() => bind(key)}
      title={'在代码中查看 ' + key}
    >
      {children}
      <Code2 />
    </button>
  )
}
function pageStart(n: number) {
  return Math.floor(n / 8) * 8
}
function pager(value: number, length: number, select: (i: number) => void, label: string) {
  if (length <= 8) return
  const from = pageStart(value)
  return (
    <span className="dbg-pager">
      <button aria-label={label + '上一组'} disabled={from === 0} onClick={() => select(from - 8)}>
        <ChevronLeft />
      </button>
      {from + 1}–{Math.min(length, from + 8)} / {length}
      <button aria-label={label + '下一组'} disabled={from + 8 >= length} onClick={() => select(from + 8)}>
        <ChevronRight />
      </button>
    </span>
  )
}
function heat(v: number, peak: number) {
  return {
    backgroundColor: `color-mix(in srgb, ${v < 0 ? 'var(--orange)' : 'var(--accent)'} ${5 + Math.min(1, Math.abs(v) / (peak || 1)) * 29}%, var(--panel))`,
  }
}
export function Vector({
  title,
  values,
  d,
  onSelect,
  variable,
}: {
  title: string
  values: number[]
  d: number
  onSelect?: (d: number) => void
  variable?: string
}) {
  const peak = Math.max(...values.map(Math.abs))
  const start = pageStart(d)
  return (
    <div className="dbg-vector">
      <div className="dbg-flex">
        {variable ? <Variable name={variable}>{title}</Variable> : <b>{title}</b>}
        {onSelect ? pager(d, values.length, onSelect, title) : <small>{values.length} 项</small>}
      </div>
      <div className="dbg-values">
        {values.slice(start, start + 8).map((v, k) => (
          <button
            key={k}
            aria-label={title + ' 第 ' + (start + k + 1) + ' 项'}
            aria-pressed={d === start + k}
            style={heat(v, peak)}
            onClick={() => onSelect?.(start + k)}
            title={String(v)}
          >
            <i>{start + k + 1}</i>
            <span>
              <u
                style={{
                  height: (Math.abs(v) / (peak || 1)) * 47 + '%',
                  ...(v < 0 ? { top: '50%', background: 'var(--orange)' } : { bottom: '50%' }),
                }}
              />
            </span>
            <b>{fmt(v, 3)}</b>
          </button>
        ))}
      </div>
    </div>
  )
}
function Projection({ m }: { m: Linear }) {
  const { lesson: l, change, step, symbol, j } = useWalkView()
  const [focus, pick] = useState<number>()
  const { progress } = useClock()
  const col = focus ?? Math.min(7, Math.floor(progress * 9))
  const d = l.index!,
    row = pageStart(d),
    column = pageStart(col)
  const input = m.input,
    weights = m.weights,
    current = weights[d]
  const select = (i: number) => change({ d: i })
  const peak = Math.max(
    ...weights
      .slice(row, row + 8)
      .flat()
      .map(Math.abs),
  )
  const terms = input.map((v, i) => v * current[i])
  const other = m.output[d] - terms[col]
  const running = terms.slice(0, col + 1).reduce((sum, x) => sum + x, 0)
  return (
    <section className="dbg-matrix">
      <div className="dbg-flex">
        <Variable name={l.variables[0][0]}>输入向量 · {input.length} 项</Variable>
        {pager(col, input.length, pick, '输入列')}
      </div>
      <div className={'dbg-math-row dbg-input ' + (symbol === l.variables[0][0] ? 'selected' : '')}>
        <b>输入</b>
        {input.slice(column, column + 8).map((x, k) => (
          <button
            key={k}
            title={String(x)}
            aria-pressed={column + k === col}
            onClick={() => pick(column + k)}
          >
            {fmt(x, 3)}
          </button>
        ))}
        <b>结果</b>
      </div>
      <div className="dbg-flex">
        <b>
          权重矩阵 · {weights.length} × {input.length}
        </b>
        {pager(d, weights.length, select, '输出行')}
      </div>
      {weights.slice(row, row + 8).map((line, i) => {
        const y = row + i,
          active = d === y
        return (
          <div key={y} className="dbg-math-row" data-selected={active}>
            <button aria-pressed={active} onClick={() => select(y)}>
              {step.op === 'sample' ? 300 + y : '行 ' + (y + 1)}
            </button>
            {line.slice(column, column + 8).map((w, x) => (
              <button
                key={x}
                aria-label={`权重 第 ${y + 1} 行 第 ${column + x + 1} 列`}
                style={heat(w, peak)}
                data-column={col === column + x}
                aria-pressed={active && col === column + x}
                title={String(w)}
                onClick={() => {
                  select(y)
                  pick(column + x)
                }}
              >
                {fmt(w, 2)}
              </button>
            ))}
            <button
              className="dbg-y"
              aria-label={'结果第 ' + (y + 1) + ' 项'}
              aria-pressed={active}
              title={String(m.output[y])}
              onClick={() => select(y)}
            >
              {fmt(m.output[y], 3)}
            </button>
          </div>
        )
      })}
      <div className="dbg-formula">
        <strong>
          第 {d + 1} 行 · 第 {col + 1} 列
        </strong>
        <code>
          {fmt(input[col], 5)} × {fmt(current[col], 5)} = {fmt(terms[col], 6)}
        </code>
        {j.playing && input.length === 8 ? (
          <div>
            前 {col + 1} 项累加 <ArrowRight /> <b>{fmt(running)}</b>
          </div>
        ) : (
          <div>
            再加上其他 {input.length - 1} 项的和 {fmt(other)} <ArrowRight /> <b>{fmt(m.output[d])}</b>
          </div>
        )}
      </div>
    </section>
  )
}

function Address({ data }: { data: LayerData }) {
  const { r, j, symbol } = useWalkView()
  const { progress } = useClock()
  const { write: w, query: q } = data
  const calculations = [
    ['local_positions', '位置换成下标', `${q + 1} − 1 = ${q}`],
    ['block_indices', '按块长切分', `${q} ÷ ${r.scenario.block} = ${w.block} 余 ${w.slot}`],
    ['block_numbers', '从块表取页号', `B${w.block} → P${w.ref?.id}`],
    ['slot_ids', '定位到槽', `${w.ref?.id} × ${r.scenario.block} + ${w.slot} = ${w.linearSlot}`],
  ]
  return (
    <>
      <div className="dbg-address">
        {calculations.map(([name, title, value], i) => (
          <div
            key={name}
            data-highlight={name === 'block_indices' && ['block_offsets', 'kv_block_size'].includes(symbol)}
            data-current={j.playing && Math.floor(progress * 4) === i}
          >
            <Variable name={name}>{title}</Variable>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <PageSlice info={w} written={false} />
    </>
  )
}
function Tabs({
  values,
  value,
  select,
}: {
  values: string[]
  value: number
  select: (value: number) => void
}) {
  return (
    <div className="dbg-tabs">
      {values.map((v, i) => (
        <button key={v} aria-pressed={value === i} onClick={() => select(i)}>
          {v}
        </button>
      ))}
    </div>
  )
}
function Attention({ data }: { data: LayerData }) {
  const { r, t, step, pin, probe, change, go } = useWalkView()
  const { row, used, source, query } = data
  const { op } = step
  const d = row.dim
  const [term, setTerm] = useState(0)
  const pos = Math.min(term, row.width - 1)
  const items = row.scores.map((score, i) => ({ score, i }))
  const ranked = [...items]
    .filter((x) => Number.isFinite(x.score))
    .sort((a, b) => (op === 'index' ? row.indexScores[b.i] - row.indexScores[a.i] : b.score - a.score))
  const peak = Math.max(...row.weights)
  const start = Math.min(Math.max(0, t.token - 3), Math.max(0, items.length - 7))
  const raw = op === 'index' ? row.indexScores : row.scores
  return (
    <>
      <div className="dbg-dependency">
        <div>
          <Variable name="q">当前查询</Variable>
          <b>#{query + 1}</b>
        </div>
        <ArrowRight />
        <div>
          <Variable name={r.model.compressed ? 'kv_cache' : 'block_table'}>历史位置</Variable>
          <b>#{t.token + 1}</b>
        </div>
        <ArrowRight />
        <div>
          <span>从这里取值</span>
          <b>{used ? 'P' + source.ref?.id + ' · 第 ' + (source.slot + 1) + ' 格' : '跳过'}</b>
        </div>
      </div>
      {op === 'score' && used && (
        <>
          <div className="dbg-flex">
            <b>点积 · {row.width} 对数相乘后相加</b>
            {pager(pos, row.width, setTerm, '点积')}
          </div>
          <div className="dbg-pairs">
            {[
              ['Q', row.qPrime],
              ['K', row.kPrime],
              ['乘积', row.qPrime.map((v, i) => v * row.kPrime[i])],
            ].map(([title, x]) => (
              <div key={String(title)}>
                <b>{String(title)}</b>
                {(x as number[]).slice(pageStart(pos), pageStart(pos) + 8).map((v, i) => (
                  <button
                    key={i}
                    title={String(v)}
                    aria-pressed={pos % 8 === i}
                    onClick={() => setTerm(pageStart(pos) + i)}
                  >
                    {fmt(v, 3)}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <p className="dbg-detail">
            第 {pos + 1} 对　{fmt(row.qPrime[pos])} × {fmt(row.kPrime[pos])} ≈{' '}
            {fmt(row.qPrime[pos] * row.kPrime[pos])}　·　全部相加 {fmt(row.product)}
          </p>
        </>
      )}
      <div className="dbg-flex">
        <b>
          #{query + 1} 的注意力 · {ranked.length} 个有效位置
        </b>
        <small>点击柱子切换位置</small>
      </div>
      <div className="dbg-bars" role="group" aria-label="历史位置的注意力权重">
        {row.weights.map((w, i) => (
          <button
            key={i}
            tabIndex={i === t.token ? 0 : -1}
            aria-label={'查看位置 ' + (i + 1) + ' 的权重'}
            title={'#' + (i + 1) + ' · ' + fmt(w, 8)}
            aria-pressed={i === t.token}
            onClick={() => pin({ token: i })}
          >
            <i style={{ height: (100 * w) / (peak || 1) + '%' }} />
          </button>
        ))}
      </div>
      <div className="dbg-neighbors">
        {items.slice(start, start + 7).map(({ i }) => (
          <button key={i} aria-pressed={i === t.token} onClick={() => pin({ token: i })}>
            <b>#{i + 1}</b>
            <small>{op === 'index' ? '索引' : '分数'}</small>
            <code>{fmt(raw[i], 3)}</code>
            <small>权重</small>
            <code>{fmt(row.weights[i], 6)}</code>
          </button>
        ))}
      </div>
      {op === 'index' && (
        <div className="dbg-inline-list">
          入选前 5 位{' '}
          {ranked.slice(0, 5).map(({ i }) => (
            <button key={i} onClick={() => pin({ token: i })}>
              #{i + 1}
            </button>
          ))}
        </div>
      )}
      {op === 'weight' && (
        <details>
          <summary>核对分母和每一列的权重</summary>
          <div className="dbg-terms">
            {ranked.map(({ score, i }) => (
              <button key={i} onClick={() => pin({ token: i })}>
                #{i + 1}　exp({fmt(score, 4)} − {fmt(row.max, 4)}) ÷ {fmt(row.divisor, 4)} ≈{' '}
                {fmt(row.weights[i], 8)}
              </button>
            ))}
          </div>
        </details>
      )}
      {op === 'weight' && (
        <p className="dbg-detail">
          最大分数 {fmt(row.max)}　·　指数和 {fmt(row.divisor)}　·　全部权重相加{' '}
          {fmt(row.weights.reduce((s, x) => s + x, 0))}
        </p>
      )}
      {op === 'sum' && (
        <>
          <Vector
            title="该头的输出向量"
            values={row.output}
            d={d}
            variable="output"
            onSelect={(d) => change({ d })}
          />
          <details>
            <summary>核对第 {d + 1} 项的每一列贡献</summary>
            <div className="dbg-terms">
              {ranked.map(({ i }) => (
                <button key={i} onClick={() => pin({ token: i })}>
                  #{i + 1}　{fmt(row.weights[i], 7)} × {fmt(row.values[i])} = {fmt(row.contributions[i], 8)}
                </button>
              ))}
            </div>
          </details>
        </>
      )}
      {used && (
        <button className="dbg-inline" onClick={() => go(step.event, 'store', query)}>
          查看 #{query + 1} 自己写入的缓存 <ArrowRight />
        </button>
      )}
      {r.model.queries > 1 && (
        <Tabs
          values={['组内查询头 1', '组内查询头 2']}
          value={probe.branch}
          select={(branch) => change({ branch })}
        />
      )}
    </>
  )
}
export function Arithmetic() {
  const { lesson: l, step, probe, change, data: layer, r, t, go, e } = useWalkView()
  const op = step.op
  if (!layer) return l.product ? <Projection m={l.product} /> : null
  const { own, write, forward: f } = layer
  const compressed = r.model.compressed
  const parts = r.plan.parts.map((p) => p.name)
  const d = l.index ?? 0
  const select = (d: number) => change({ d })
  const expert = f.experts[probe.expert] ?? f.experts[0]
  if (op === 'slot') return <Address data={layer} />
  if (op === 'store')
    return (
      <>
        <Tabs values={parts} value={probe.part % parts.length} select={(part) => change({ part, d: 0 })} />
        <PageSlice info={write} written />
        <Vector
          title={'缓存 · ' + parts[probe.part % parts.length]}
          variable={l.variables[1 + (probe.part % parts.length)][0]}
          d={d}
          values={l.vector!}
          onSelect={select}
        />
        <p className="dbg-detail">
          {r.plan.heads} 个本地头 · 每块 {r.scenario.block} 个位置 · 每卡每块 {bytes(r.plan.blockBytes)}
        </p>
      </>
    )
  if (['score', 'weight', 'sum', 'index'].includes(op)) return <Attention data={layer} />
  if (l.product)
    return (
      <>
        {op === 'qkv' && (
          <>
            <Tabs
              values={[
                'Q · 查询',
                ...parts.map((p, i) =>
                  compressed ? ['压缩表示', '位置分量', '检索索引'][i] : p + (i ? ' · 内容' : ' · 键'),
                ),
              ]}
              value={probe.part}
              select={(part) => change({ part, d: 0 })}
            />
            <p className="dbg-detail">
              {probe.part === 0 ? '仅供本轮使用' : '送往本层缓存'}　·　输出 {l.product.output.length} 项
            </p>
          </>
        )}
        {['gate', 'down'].includes(op) && f.router && (
          <Tabs
            values={f.experts.map((x) => '专家 ' + x.id)}
            value={probe.expert}
            select={(expert) => change({ expert })}
          />
        )}
        {op === 'gate' && (
          <Tabs values={['门控投影', '特征投影']} value={probe.part} select={(part) => change({ part })} />
        )}
        {op === 'project' && (
          <div className="dbg-inline-list">
            各头的结果{' '}
            {f.heads.map((_, i) => {
              const h = Math.floor(i / r.model.queries)
              return (
                <button
                  key={i}
                  onClick={() => {
                    go(
                      e,
                      'sum',
                      layer.query,
                      {
                        rank:
                          Math.floor(t.layer / r.plan.layersPerStage) * r.scenario.tp +
                          Math.floor(h / r.plan.heads),
                        head: h % r.plan.heads,
                      },
                      i % r.model.queries,
                    )
                  }}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
        )}
        <Projection m={l.product} />
        {op === 'down' && f.router && (
          <p className="dbg-detail">
            {f.experts.map((item) => fmt(item.share) + ' × ' + fmt(item.down.output[d])).join(' + ')} ≈{' '}
            {fmt(f.ffn[d])}
          </p>
        )}
      </>
    )
  const output = l.vector!
  const prev =
    op === 'norm'
      ? f.x
      : op === 'residual'
        ? f.x
        : op === 'ffnNorm' || op === 'hidden'
          ? f.residual
          : op === 'activate'
            ? expert.gate.output
            : op === 'rope'
              ? probe.part === 1
                ? own.kv[compressed ? 1 : 0].output
                : own.q.output.slice(compressed ? 128 : 0)
              : null
  return (
    <>
      {op === 'embed' && (
        <div className="dbg-dependency">
          <div>
            <Variable name="input_ids">输入编号</Variable>
            <b>ID {r.tokens[layer.query]}</b>
          </div>
          <ArrowRight />
          <div>
            <span>按编号查表</span>
            <b>8 个分量</b>
          </div>
        </div>
      )}
      {op === 'rope' && (
        <Tabs values={['旋转 Q', '旋转 K']} value={probe.part} select={(part) => change({ part })} />
      )}
      {prev && (
        <Vector
          title={op === 'rope' ? '旋转前' : op === 'activate' ? '门控值' : '保留的输入'}
          values={prev}
          d={d}
          onSelect={select}
        />
      )}
      {(op === 'norm' || op === 'ffnNorm') && (
        <div className="dbg-formula">
          <b>平方后求平均</b>
          <div>{prev!.map((x) => fmt(x * x, 3)).join(' + ')}</div>
          <code>÷ 8 ≈ {fmt(prev!.reduce((sum, x) => sum + x * x, 0) / 8)}</code>
        </div>
      )}
      {op === 'activate' && (
        <Vector title="另一条路径的特征" values={expert.up.output} d={d} onSelect={select} />
      )}
      {(op === 'residual' || op === 'hidden') && (
        <Vector
          title={op === 'residual' ? '多头投影结果' : '前馈网络结果'}
          values={op === 'residual' ? f.projection.output : f.ffn}
          d={d}
          onSelect={select}
        />
      )}
      <Vector
        title={
          op === 'embed' ? '输入向量' : op === 'rope' ? '旋转后' : op === 'hidden' ? '层输出' : '结果向量'
        }
        values={output}
        d={d}
        onSelect={select}
        variable={l.variables.at(-1)?.[0]}
      />
      <div className="dbg-formula">
        <strong>第 {d + 1} 项</strong>
        <code>{l.formula}</code>
        <b>{l.result}</b>
      </div>
    </>
  )
}
