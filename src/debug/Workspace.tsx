import { useEffect, useRef, useMemo } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  Layers,
  LocateFixed,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Sun,
  X,
} from 'lucide-react'
import { seq } from '../atlas/address'
import { cases } from '../flow/scenario'
import { blockTransfers, saveState } from '../flow/access'
import { ms } from '../flow/trace'
import type { Journey } from '../flow/useJourney'
import { representative } from '../flow/numerics'
import { useWalk, useWalkView, WalkProvider, ClockProvider, useClock, useProgress } from './useWalk'
import { operations, phases, phaseOf, stepTitle } from './steps'
import { Inspector } from './Inspector'
import { Arithmetic } from './Arithmetic'
import { System, sourceLabel } from './System'
import { positionText } from './input'
import { GuideLink } from '../guide/GuideLink'
import './workspace.css'

function RequestBar() {
  const { j, r, e, t, pin, drawer, expand } = useWalkView()
  const { scenario: c } = r
  const block = Math.floor(t.token / c.block),
    first = block * c.block
  const selected = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [block])
  const { generated } = e.state
  return (
    <section className="dbg-request" aria-label="输入与输出">
      <button
        className="dbg-chosen"
        aria-expanded={drawer}
        aria-label="选择任意词元"
        onClick={() => {
          j.pause()
          expand(!drawer)
        }}
      >
        <LocateFixed />
        <span>
          正在追踪
          <b>
            #{t.token + 1} · B{block}
          </b>
        </span>
        <ChevronDown />
      </button>
      <div className="dbg-blocks">
        {r.prefix.sources.map((src, i) => {
          const a = i * c.block,
            z = Math.min(a + c.block, r.input.length)
          const ready = e.kind !== 'release' && e.state.ready >= z
          return (
            <button
              key={i}
              data-source={src}
              aria-label={'选择块 B' + i}
              aria-pressed={i === block}
              ref={i === block ? selected : null}
              onClick={() => {
                if (i !== block) pin({ token: Math.min(z - 1, a + (t.token % c.block)) })
                j.pause()
                expand(!drawer || i !== block)
              }}
            >
              <strong>
                B{i}{' '}
                <span>
                  {a + 1}–{z}
                </span>
              </strong>
              <small>{e.kind === 'release' ? '已归还' : ready ? '已确认' : sourceLabel(r, i)}</small>
            </button>
          )
        })}
      </div>
      <div className="dbg-generated">
        <span>
          已生成 {generated.length} / {c.output}
        </span>
        <strong>{generated.length ? generated.slice(-4).join(' · ') : '等待首个结果'}</strong>
      </div>
      {drawer && (
        <div className="dbg-drawer">
          <div className="dbg-flex">
            <b>选择 B{block} 中的位置</b>
            <label>
              跳到第{' '}
              <input
                type="number"
                aria-label="输入位置"
                min={1}
                max={r.input.length}
                defaultValue={t.token + 1}
                onKeyDown={(ev) => {
                  const id = ev.currentTarget.valueAsNumber
                  if (ev.key === 'Enter' && id >= 1 && id <= r.input.length) pin({ token: id - 1 })
                }}
              />{' '}
              个，按回车
            </label>
            <button aria-label="收起词元" onClick={() => expand(false)}>
              <X />
            </button>
          </div>
          <div className="dbg-token-grid">
            {seq(Math.min(c.block, r.input.length - first)).map((i) => (
              <button key={i} aria-pressed={first + i === t.token} onClick={() => pin({ token: first + i })}>
                <strong>#{first + i + 1}</strong>
                <small>
                  {positionText(r, first + i)} · ID {r.tokens[first + i]}
                </small>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function Chapters() {
  const { step, steps, index, jump, r, e } = useWalkView()
  const chapter = phaseOf(step)
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [index])
  const current = steps.map((s, i) => ({ s, i })).filter((v) => v.s.event === e)
  return (
    <nav className="dbg-chapters" aria-label="请求阶段">
      <div className="dbg-cap">
        请求 R17 <span>· {r.input.length} 词元</span>
      </div>
      {phases.map((name, k) => {
        const dest = steps.findIndex((s) => phaseOf(s) === k)
        const on = chapter === k
        return (
          <div className="dbg-section" key={k} data-active={on}>
            <button
              aria-current={on ? 'step' : undefined}
              disabled={dest < 0}
              ref={on && (current.length === 1 || matchMedia('(max-width:1000px)').matches) ? active : null}
              onClick={() => jump(dest)}
            >
              <i>{!on && dest >= 0 && dest < index ? <Check /> : k + 1}</i>
              {name}
              {dest < 0 && <small>跳过</small>}
            </button>
            {on && current.length > 1 && (
              <div className="dbg-sub">
                {current.map(({ s, i }) => (
                  <button
                    key={i}
                    ref={index === i && !matchMedia('(max-width:1000px)').matches ? active : null}
                    aria-current={index === i ? 'step' : undefined}
                    onClick={() => jump(i)}
                  >
                    {stepTitle(s)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </nav>
  )
}

function Coordinates() {
  const { j, r, t, pin, step, data } = useWalkView()
  const p = r.plan
  const last = r.input.length - 1
  const ref = r.scenario.block + 5
  const newSlot = r.prefix.local + r.prefix.credit + 5
  const spots = [...new Set([ref, newSlot, last])].filter((x) => x >= 0 && x < r.input.length)
  return (
    <div className="dbg-coordinates" onPointerDown={j.pause}>
      {spots.map((x) => (
        <button
          key={x}
          aria-pressed={x === t.token}
          title={'选择第 ' + (x + 1) + ' 个位置'}
          onClick={() => pin({ token: x })}
        >
          #{x + 1}
        </button>
      ))}
      <i />
      <label>
        层
        <select aria-label="观察层" value={t.layer} onChange={(ev) => pin({ layer: +ev.target.value })}>
          {seq(p.layers).map((i) => (
            <option key={i} value={i}>
              L{i}
            </option>
          ))}
        </select>
      </label>
      <label>
        卡
        <select aria-label="观察设备" value={t.rank} onChange={(ev) => pin({ rank: +ev.target.value })}>
          {seq(p.rankCount).map((i) => (
            <option key={i}>{i}</option>
          ))}
        </select>
      </label>
      {!r.model.compressed && (
        <label>
          头
          <select aria-label="观察头" value={t.head} onChange={(ev) => pin({ head: +ev.target.value })}>
            {seq(p.heads).map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
      )}
      {data && step.event.work && (
        <label>
          查询
          <select
            aria-label="查询位置"
            value={data.query}
            onChange={(ev) => pin({ query: +ev.target.value })}
          >
            {seq(step.event.work[1] - step.event.work[0]).map((i) => {
              const q = step.event.work![0] + i
              return (
                <option key={q} value={q}>
                  #{q + 1}
                </option>
              )
            })}
          </select>
        </label>
      )}
    </div>
  )
}

function Playback() {
  const { j, index, steps, step, toggle, jump, read, nextUse } = useWalkView()
  const { time, progress } = useClock()
  const options = useMemo(
    () =>
      steps.map((s, i) => (
        <option key={i} value={i}>
          {i + 1} ·{' '}
          {s.query !== undefined && s.op !== 'prefill' && s.op !== 'decode'
            ? '#' + (s.query + 1) + ' · '
            : ''}
          {stepTitle(s)}
        </option>
      )),
    [steps],
  )
  const end = index === steps.length - 1
  return (
    <footer className="dbg-footer">
      <div className="dbg-buttons">
        <button aria-label="从头播放" title="从头播放" onClick={() => jump(0, true)}>
          <RotateCcw />
        </button>
        <button aria-label="上一步" disabled={!index} onClick={() => jump(index - 1)}>
          <ChevronLeft />
        </button>
        <button className="dbg-primary" aria-label={j.playing ? '暂停讲解' : '播放讲解'} onClick={toggle}>
          {j.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          {j.playing ? '暂停' : end ? '重播' : '播放'}
        </button>
        <button aria-label="下一步" disabled={end} onClick={() => jump(index + 1)}>
          <ChevronRight />
        </button>
        <select aria-label="讲解倍速" value={j.speed} onChange={(ev) => j.rate(+ev.target.value)}>
          {[0.5, 1, 1.5, 2, 4].map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </select>
      </div>
      <div className="dbg-progress">
        <label>
          <select aria-label="定位讲解步骤" value={index} onChange={(ev) => jump(+ev.target.value)}>
            {options}
          </select>
          <time>
            {step.at === step.until ? '展开同一步' : '模拟时间'} {ms(time)}
          </time>
        </label>
        <input
          aria-label="请求进度"
          type="range"
          min={0}
          max={steps.length - 1}
          value={index}
          style={{
            background:
              'linear-gradient(to right, var(--accent) ' +
              (100 * (index + (end ? 0 : progress))) / (steps.length - 1) +
              '%, var(--line) 0%)',
          }}
          onChange={(ev) => jump(+ev.target.value)}
        />
      </div>
      <button
        className="dbg-next"
        onClick={nextUse}
        disabled={!read}
        title={read ? '定位到第 ' + (read.query + 1) + ' 个查询' : '此后没有同一页上的有效读取'}
      >
        {read ? '下一次使用' : '无后续读取'} <ArrowRight />
      </button>
    </footer>
  )
}

function Center() {
  const { step, r, t, j, e, lesson, data, go, symbol, mark, back, canBack } = useWalkView()
  const area = useRef<HTMLDivElement>(null)
  useEffect(() => {
    area.current?.scrollTo(0, 0)
    area.current?.closest('.dbg-body')?.scrollTo(0, 0)
  }, [step.event.id, step.op])
  const selected = lesson.variables.find((v) => v[0] === symbol)
  const inspect = () => {
    j.pause()
    j.inspect('data')
    j.drill(
      step.op === 'store' ? 'tensor' : step.op === 'slot' ? 'pool' : data ? 'attention' : e.focus,
      data && ['store', 'slot'].includes(step.op) ? { token: data.query } : {},
    )
  }
  return (
    <section className="dbg-main">
      <div className="dbg-stage" ref={area} key={step.event.id + '-' + step.op}>
        <div className="dbg-kicker">
          {canBack && (
            <button onClick={back}>
              <ArrowLeft /> 返回
            </button>
          )}
          <b>{phases[phaseOf(step)]}</b>
          <span>/</span> {operations[step.op]}
          {step.query !== undefined && <span>· 计算 #{step.query + 1}</span>}
          <button className="dbg-detail-link" onClick={inspect}>
            <Box /> 工程视图
          </button>
        </div>
        <h1>{lesson.title}</h1>
        <p className="dbg-summary">{lesson.summary}</p>
        {selected && (
          <button className="dbg-bound" onClick={() => mark('')}>
            <code>{symbol}</code> {selected[1]} = {selected[2]} <X />
          </button>
        )}
        <div className="dbg-art" onClickCapture={j.pause}>
          {data ? <Arithmetic /> : <System />}
        </div>
        {e.work && !data && step.query !== undefined && r.scenario.model !== 'v4' && j.info.scalar && (
          <button className="dbg-inline" onClick={() => go(e, 'slot', step.query)}>
            展开 #{step.query + 1} 的计算 <ArrowRight />
          </button>
        )}
        {data && (
          <small className="dbg-disclaimer">
            单层教学计算 · 8 维输入 ·{' '}
            {t.layer === representative(r.plan)
              ? '当前层驱动示例词表'
              : '本层独立试算，生成使用 L' + representative(r.plan)}{' '}
            · 其他层仅模拟调度与存储
          </small>
        )}
      </div>
      <WriteStatus />
      <Coordinates />
    </section>
  )
}

function WriteStatus() {
  const { r, e, t, go } = useWalkView()
  const { time } = useClock()
  const saving = saveState(blockTransfers(r, e, t), time)
  if (saving) {
    const start =
      r.events.find((x) => x.kind === 'save' && x.tasks.includes(saving.op.id)) ??
      r.events.find((x) => x.kind === 'save' && x.tasks.includes(saving.op.peer!))
    return (
      <button className="dbg-writing" onClick={() => start && go(start)}>
        <span>
          {saving.label} · {saving.writing ? '显存 → 主机内存' : '主机内存 → 存储'} ·{' '}
          {Math.floor(saving.progress * 100)}%
        </span>
        <span>后台写回，尚未发布</span>
      </button>
    )
  }
  if (e.state.written.length)
    return (
      <small className="dbg-completed">
        已发布 {e.state.written.map((b) => 'B' + b).join('、')} · 完整块可复用
      </small>
    )
  return null
}
function PlaybackClock({ children }: { children: React.ReactNode }) {
  const { item, j, advance } = useWalkView()
  const value = useProgress(item, j, advance)
  return <ClockProvider value={value}>{children}</ClockProvider>
}
export function Workspace({ j }: { j: Journey }) {
  const w = useWalk(j)
  const c = j.trace.scenario
  return (
    <WalkProvider value={w}>
      <PlaybackClock>
        <header className="dbg-top">
          <button
            className="dbg-brand"
            title="打开四层全景"
            onClick={() => {
              j.toSetup()
              j.configureSetup(false)
            }}
          >
            <Layers /> <b>Inference Lab</b>
            <small>2.0</small>
          </button>
          <GuideLink point={j.returnTo} />
          <button className="dbg-scene" onClick={() => j.display('presets')} aria-label="选择案例">
            <span>{String(c.preset).padStart(2, '0')}</span> {cases[c.preset - 1].name}
            <ChevronDown />
          </button>
          <div className="dbg-utilities">
            {j.b && (
              <div className="dbg-compare">
                {(['A', 'B'] as const).map((arm) => (
                  <button key={arm} aria-pressed={j.arm === arm} onClick={() => j.switchArm(arm)}>
                    {arm}
                  </button>
                ))}
              </div>
            )}
            <button aria-label="对照运行" title="对照运行" onClick={() => j.display('compare')}>
              <GitCompareArrows />
              <span>对照运行</span>
            </button>
            <button
              aria-label="实验条件"
              title="实验条件"
              onClick={() => {
                j.toSetup()
                j.configureSetup(true)
              }}
            >
              <Settings2 />
              <span>实验条件</span>
            </button>
            <button aria-label="原理索引" title="原理索引" onClick={() => j.display('knowledge')}>
              <BookOpen />
              <span>原理索引</span>
            </button>
            <button
              aria-label="切换主题"
              onClick={() => {
                j.pause()
                j.setLight(!j.light)
              }}
            >
              {j.light ? <Moon /> : <Sun />}
            </button>
          </div>
        </header>
        <RequestBar />
        {j.other && (
          <div className="dbg-comparison">
            <strong>
              {j.arm} ·{' '}
              {c.strategy === 'Layerwise'
                ? '分层加载'
                : c.model === 'mixed'
                  ? '滑动窗口与全注意力'
                  : c.model === 'full'
                    ? '全注意力'
                    : c.rewarmed
                      ? '前缀重放'
                      : '当前请求'}
            </strong>
            <span>
              A 算 {j.a.recomputed} 个输入位置　B 算 {j.b!.recomputed} 个
            </span>
            <span>
              首个输出　{j.a.first !== null ? ms(j.a.first - j.a.start) : '无'} →{' '}
              {j.b!.first !== null ? ms(j.b!.first - j.b!.start) : '无'}
            </span>
            {j.dif && (
              <button
                onClick={() => {
                  j.pause()
                  w.go(j.trace.events[j.arm === 'A' ? j.dif!.a : j.dif!.b])
                }}
              >
                定位首次分歧 <ArrowRight />
              </button>
            )}
          </div>
        )}
        {j.notice && <div className="dbg-alert">{j.notice}</div>}
        <div className="dbg-body">
          <Chapters />
          <Center />
          <Inspector />
        </div>
        <Playback />
      </PlaybackClock>
    </WalkProvider>
  )
}
