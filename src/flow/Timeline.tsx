import { memo, useMemo, useLayoutEffect, useRef } from 'react'
import { GanttChart, ArrowRight, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react'
import { fmt } from '../atlas/address'
import { lanes, ms, phases, type RequestTrace, type Task, type Lane } from './trace'
import type { Journey } from './useJourney'

export function BlockStrip({ j }: { j: Journey }) {
  const { prefix: p, scenario: c } = j.trace
  const n = p.sources.length,
    chosen = j.info.block
  const cells: { from: number; to: number; source: string }[] = []
  const names: Record<string, string> = {
    HBM: 'HBM',
    DRAM: '主机',
    SSD: c.backend === 'Posix' ? 'SSD' : c.backend,
    compute: '重算',
    tail: '尾块',
  }
  for (const [i, o] of p.sources.entries()) {
    const source = i === n - 1 && c.input.length % c.block > 0 ? 'tail' : o
    if (n > 8 && cells.at(-1)?.source === source) cells.at(-1)!.to = i
    else cells.push({ from: i, to: i, source })
  }
  return (
    <section className="input-preview">
      <div className="inline-spread">
        <b>输入序列</b>
        <span>
          <strong>{fmt(c.input.length)}</strong> tokens　
          <ArrowRight />
          　输出 {c.output}
        </span>
      </div>
      <div className="sequence-strip">
        {cells.map(({ from, to, source }) => {
          const end = Math.min(c.input.length, (to + 1) * c.block)
          const label = 'B' + from + (to === from ? '' : '–' + to)
          return (
            <button
              key={from}
              className={'residence-' + source}
              title={`${label} · 位置 ${from * c.block + 1}–${end}`}
              aria-pressed={chosen >= from && chosen <= to}
              onClick={() => j.select(j.blockTarget(from))}
            >
              <i />
              <b>{label}</b>
              <span>{names[source]}</span>
            </button>
          )
        })}
      </div>
      <small>
        关注第 {j.target.token + 1} 个 token　·　B{chosen} 内偏移 {j.info.slot}　·　每块 {c.block} 个位置
      </small>
    </section>
  )
}

// Render one representative span per horizontal pixel for very dense
// tracks. The event timeline, task inspector and byte totals stay exact.
function spans(trace: RequestTrace, lane: Lane) {
  const tasks = trace.tasks.filter((t) => t.lane === lane)
  const width = 1200
  if (tasks.length <= width) return tasks
  const bins = new Map<number, Task>()
  for (const t of tasks) {
    const x = Math.floor((width * t.start) / trace.end)
    const prev = bins.get(x)
    if (!prev || prev.end < t.end) bins.set(x, t)
  }
  return Array.from(bins.values())
}

function Tracks({ trace, j }: { trace: RequestTrace; j: Journey }) {
  const rows = useMemo(() => lanes.map((lane) => spans(trace, lane)), [trace])
  return (
    <div className="req-tracks">
      <div className="lane-names">
        {lanes.map((x) => (
          <span key={x}>{x}</span>
        ))}
      </div>
      <div className="track-area">
        {lanes.map((lane, i) => (
          <div className="req-lane" key={lane}>
            {rows[i].map((t) => (
              <button
                data-kind={t.kind}
                key={t.id}
                title={`${t.name} · ${ms(t.start)} – ${ms(t.end)}`}
                aria-label={`${lane} · ${t.name} · ${t.id}`}
                aria-current={t.start <= j.time && t.end > j.time ? 'step' : undefined}
                onClick={() => j.task(t.id)}
                style={{
                  left: (100 * t.start) / trace.end + '%',
                  width: (100 * (t.end - t.start)) / trace.end + '%',
                }}
              />
            ))}
          </div>
        ))}
        <i className="req-playhead" style={{ left: (100 * j.time) / trace.end + '%' }} />
      </div>
    </div>
  )
}
const Decisions = memo(function Decisions({ trace }: { trace: RequestTrace }) {
  return trace.events.map((e) => (
    <option key={e.id} value={e.id}>
      {String(e.id + 1).padStart(2, '0')} / {trace.events.length}　{e.title}
    </option>
  ))
})
export function Timeline({ j }: { j: Journey }) {
  const { trace, event, view } = j
  const nav = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = nav.current
    const active = row?.querySelector<HTMLButtonElement>('[aria-current]')
    if (!row || !active || row.scrollWidth <= row.clientWidth) return
    const area = row.getBoundingClientRect(),
      current = active.getBoundingClientRect()
    if (current.left < area.left || current.right > area.right)
      row.scrollLeft += current.left - area.left + (current.width - area.width) / 2
  }, [event.phase, j.tracks])
  const playhead = Number(j.time.toFixed(3))
  return (
    <section className="req-timeline" aria-label="执行时间轴">
      <div className="timeline-transport">
        <div className="playback">
          <button title="从入口重放" aria-label="从入口重放" onClick={() => j.seek(1)}>
            <RotateCcw />
          </button>
          <button
            title="上一步"
            aria-label="上一步"
            disabled={view.step === 0}
            onClick={() => j.seek(view.step - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            title={j.playing ? '暂停' : '播放'}
            aria-label={j.playing ? '暂停' : '播放'}
            className="transport-play"
            onClick={j.toggle}
          >
            {j.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button
            className="next-event"
            disabled={view.step === trace.events.length - 1}
            onClick={() => j.seek(view.step + 1)}
          >
            下一步 <ChevronRight />
          </button>
          <select aria-label="播放倍速" value={j.speed} onChange={(e) => j.rate(+e.target.value)}>
            {[0.5, 1, 1.5, 2, 4].map((x) => (
              <option key={x} value={x}>
                {x}×
              </option>
            ))}
          </select>
        </div>
        <div className="step-chooser">
          <span aria-hidden="true">
            {view.step + 1} / {trace.events.length} ▾
          </span>
          <select
            className="timeline-select"
            aria-label="跳转事件"
            value={view.step}
            onChange={(e) => j.seek(+e.target.value)}
          >
            <Decisions trace={trace} />
          </select>
        </div>
        <input
          type="range"
          className="time-seek"
          aria-label="执行时刻"
          min={0}
          max={trace.end}
          step={0.0001}
          value={j.time}
          style={{ '--time': (100 * j.time) / trace.end + '%' } as React.CSSProperties}
          onChange={(e) => j.scrub(Number(e.target.value))}
        />
        <span className="clock-text" title="教学模拟耗时">
          {view.step === 0 ? '启动' : '模拟 ' + ms(playhead)} <small>/ {ms(trace.end)}</small>
        </span>
        <button
          className="track-toggle"
          aria-label="执行轨道"
          aria-expanded={j.tracks}
          onClick={() => {
            j.pause()
            j.expandTracks(!j.tracks)
          }}
        >
          <GanttChart />
          时序
        </button>
      </div>
      {j.tracks && (
        <>
          <Tracks trace={trace} j={j} />
          <div className="phase-links" ref={nav}>
            {phases.map((phase, i) => {
              const at = trace.events.find((e) => e.phase === i)
              if (!at) return null
              return (
                <button
                  key={phase}
                  aria-current={event.phase === i ? 'step' : undefined}
                  onClick={() => j.seek(at.id)}
                >
                  {phase}
                </button>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
