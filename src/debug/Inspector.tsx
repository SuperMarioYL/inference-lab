import { useEffect, useState, useRef } from 'react'
import { ArrowUpRight, ArrowRight, Code2, CornerDownRight, GitBranch, Calculator } from 'lucide-react'
import { refUrl } from '../atlas/catalog'
import { ms } from '../flow/trace'
import { useWalkView, useClock, type InspectorTab } from './useWalk'
import excerpts from './excerpts.json'
import { numberText as numbers } from './lesson'
import { cacheOrigin, parents, stepTitle } from './steps'

function Code() {
  const { lesson: l, symbol, bind, step } = useWalkView()
  const [choice, pick] = useState(0)
  const ids = l.sources
  useEffect(() => {
    if (!symbol) return
    const found = ids.findIndex((id) =>
      excerpts.snippets[id].lines.some((line) => line.split(/\W+/).includes(symbol)),
    )
    if (found >= 0) pick(found)
  }, [symbol])
  const source = excerpts.snippets[ids[choice] ?? ids[0]]
  const space = Math.min(...source.lines.filter((line) => line.trim()).map((line) => line.search(/\S/)))
  const selected = l.variables.filter(([v]) => source.lines.some((line) => line.split(/\W+/).includes(v)))
  const local =
    (step.query !== undefined && step.op !== 'prefill' && step.op !== 'decode') ||
    step.op === 'sample' ||
    step.op === 'choose'
  return (
    <>
      <div className="dbg-source-head">
        {ids.map((id, i) => (
          <button key={id} aria-pressed={i === choice} onClick={() => pick(i)}>
            {excerpts.snippets[id].symbol.split('.').at(-1)}
          </button>
        ))}
      </div>
      <a
        className="dbg-source-file"
        href={refUrl(source.path, source.first) + '-L' + source.last}
        target="_blank"
        rel="noreferrer"
      >
        {source.path.split('/').at(-1)} · L{source.first}–{source.last} <ArrowUpRight />
      </a>
      <div className="dbg-code" tabIndex={0} aria-label="上游源码">
        {source.lines.map((line, i) => (
          <div key={i}>
            <i>{source.first + i}</i>
            <code>
              {line
                .slice(space)
                .split(/(\b[A-Za-z_]\w*\b)/g)
                .map((word, k) =>
                  selected.some(([v]) => word === v) ? (
                    <button key={k} data-var={word} aria-pressed={symbol === word} onClick={() => bind(word)}>
                      {word}
                    </button>
                  ) : (
                    word
                  ),
                )}
            </code>
          </div>
        ))}
      </div>
      <h3>本例变量</h3>
      <Variables />
      <small>
        数值来自浏览器模拟。上方是对应实现节选，部分运算在上游会合并执行。点击标色变量定位图中对象。
      </small>
      <details>
        <summary>
          版本与许可 · {source.project === 'ucm' ? 'UCM' : 'vLLM'}{' '}
          {excerpts.revs[source.project as keyof typeof excerpts.revs].slice(0, 8)}
        </summary>
        <p>
          {source.symbol} · {source.path}
        </p>
        <pre>
          {source.attribution.join('\n') +
            '\n' +
            excerpts.licenses[source.project as keyof typeof excerpts.revs]}
        </pre>
      </details>
      <p className="dbg-local">
        本页计算 · {local ? 'src/flow/numerics.ts · TeachingModel' : 'src/flow/trace.ts · Execution'}
      </p>
    </>
  )
}
function Variables() {
  const { lesson: l, symbol, bind } = useWalkView()
  return (
    <div className="dbg-vars">
      {l.variables.map(([id, name, v]) => (
        <button key={id} aria-pressed={symbol === id} onClick={() => bind(id)}>
          <span>
            {name}
            <code>{id}</code>
          </span>
          <strong>{v}</strong>
        </button>
      ))}
    </div>
  )
}
function Data() {
  const {
    lesson: l,
    step,
    steps,
    index,
    show,
    jump,
    read,
    nextUse,
    data,
    probe,
    change,
    writer,
    jumpLast,
    go,
    t,
    r,
    followParent,
  } = useWalkView()
  const origin =
    data?.used && (step.op === 'score' || step.op === 'sum') ? cacheOrigin(r, step, t) : undefined
  const valuePath = step.op === 'qkv' && r.plan.parts[probe.part - 1]?.name === 'V'
  const next = steps[index + 1]
  const first = l.variables[0]
  const upstream = parents(steps, index)
  return (
    <>
      <div className="dbg-chain">
        <section>
          <h3>输入</h3>
          <button className="dbg-in" onClick={() => show('源码')}>
            <span>{first[1]}</span> <b>{first[2]}</b>
          </button>
          {upstream.length > 0 && (
            <div className="dbg-origins">
              来自{' '}
              {origin && (
                <button
                  onClick={() =>
                    go(origin.event, origin.op, origin.query, {
                      part: Number(step.op === 'sum' && !r.model.compressed),
                    })
                  }
                >
                  {origin.label}
                </button>
              )}
              {upstream.map((i) => (
                <button key={i} onClick={() => followParent(i)}>
                  {stepTitle(steps[i])}
                </button>
              ))}
            </div>
          )}
          {l.product && (
            <small>
              {l.product.input.length} 项输入 × {l.product.weights.length} 行权重
            </small>
          )}
        </section>
        <section>
          <h3>怎么算</h3>
          <p className="dbg-eq">{l.formula}</p>
          {l.product && (
            <details>
              <summary>查看全部 {l.product.input.length} 项乘加</summary>
              <div className="dbg-terms">
                {l.product.input.map((x, i) => {
                  const weight = l.product!.weights[l.index!][i]
                  return (
                    <code key={i}>
                      {numbers(x)} × {numbers(weight)} = {numbers(x * weight)}
                    </code>
                  )
                })}
              </div>
            </details>
          )}
        </section>
        <section>
          <h3>结果</h3>
          <strong className="dbg-out">{l.result}</strong>
        </section>
        <section>
          <h3>数据去向</h3>
          <p>{l.next}</p>
          {valuePath ? (
            <button className="dbg-inline" onClick={() => go(step.event, 'store', step.query, { part: 1 })}>
              <CornerDownRight /> 直接看 V 写入缓存 <ArrowRight />
            </button>
          ) : (
            next && (
              <button className="dbg-inline" onClick={() => jump(index + 1)}>
                <CornerDownRight /> {stepTitle(next)} <ArrowRight />
              </button>
            )
          )}
          {step.op === 'store' && step.query === t.token && read && (
            <button className="dbg-inline" onClick={nextUse}>
              谁还会读它？
              <ArrowRight />
            </button>
          )}
        </section>
      </div>
      {l.vector && (
        <label className="dbg-field">
          观察第几项
          <input
            type="number"
            min="1"
            max={l.vector.length}
            key={l.index}
            defaultValue={l.index! + 1}
            onBlur={(ev) => {
              const input = ev.currentTarget
              const d = input.valueAsNumber - 1
              if (Number.isInteger(d) && d >= 0 && d < l.vector!.length) change({ d })
              else input.value = String(l.index! + 1)
            }}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter') ev.currentTarget.blur()
            }}
          />
        </label>
      )}
      <div className="dbg-shortcuts">
        {writer && step.query !== t.token && (
          <button onClick={() => go(writer, 'slot', t.token)}>
            看 #{t.token + 1} 怎么算 <ArrowRight />
          </button>
        )}
        {jumpLast && t.token < r.input.length - 1 && step.query !== r.input.length - 1 && (
          <button onClick={jumpLast}>
            看 #{r.input.length} 如何读取 <ArrowRight />
          </button>
        )}
      </div>
      <button className="dbg-link" onClick={() => show('源码')}>
        <Code2 />
        看代码 · {excerpts.snippets[l.sources[0]].symbol}
      </button>
    </>
  )
}
function History() {
  const { t, stops, visit } = useWalkView()
  const { time } = useClock()
  const active = stops.findLastIndex((s) => s.time <= time + 1e-8)
  return (
    <>
      <h3>第 {t.token + 1} 个位置的完整记录</h3>
      <div className="dbg-history">
        {stops.map((s, i) => (
          <button key={i} aria-current={active === i ? 'step' : undefined} onClick={() => visit(s)}>
            <time>{ms(s.time)}</time>
            <b>{s.title}</b>
            <span>{s.detail}</span>
          </button>
        ))}
      </div>
    </>
  )
}
export function Inspector() {
  const { step, tab, show, j, lesson } = useWalkView()
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (tab !== '数据' && matchMedia('(max-width:800px)').matches)
      panel.current?.scrollIntoView({ block: 'start' })
  }, [tab])
  return (
    <aside ref={panel} className="dbg-inspector" aria-label="本步检查器" onPointerDown={j.pause}>
      <nav>
        {(['数据', '源码', '去向'] as InspectorTab[]).map((name, i) => (
          <button key={name} onClick={() => show(name)} aria-pressed={tab === name}>
            {[<Calculator />, <Code2 />, <GitBranch />][i]}
            {['计算', '看代码', '追踪记录'][i]}
          </button>
        ))}
      </nav>
      <div className="dbg-inside" key={tab + step.op + step.event.id}>
        {tab === '源码' ? <Code key={lesson.sources[0]} /> : tab === '去向' ? <History /> : <Data />}
      </div>
    </aside>
  )
}
