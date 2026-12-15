import { createContext, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { Journey } from '../flow/useJourney'
import { normalizeTarget, type Target } from '../flow/inspect'
import { eventAt, trackedPositions, type ExecutionEvent, type RequestTrace } from '../flow/trace'
import { initialProbe, layerData, mathLesson, systemLesson, type Probe } from './lesson'
import { nextRead, stepIndex, stepKey, walkSteps, type Operation, type WalkStep } from './steps'
import { readSpan } from '../flow/access'
import { objectHistory } from '../flow/lineage'

export type InspectorTab = '数据' | '源码' | '去向'
// Only transport and playback indicators need frame-rate updates.
const clockContext = createContext({ progress: 0, time: 0 })
export const ClockProvider = clockContext.Provider
export const useClock = () => useContext(clockContext)
const walkContext = createContext<ReturnType<typeof useWalk> | null>(null)
export const WalkProvider = walkContext.Provider
export function useWalkView() {
  return useContext(walkContext)!
}

function duration(s: WalkStep) {
  if (s.op === 'entry') return 7200
  if (s.brief) return s.event.work ? 1650 : 900
  if (s.op === 'queue' || s.op === 'allocate' || s.op === 'collective') return 3200
  return s.query !== undefined ? 5100 : 4300
}

export function useProgress(item: WalkStep, j: Journey, advance: () => void) {
  const restored =
    item.until === item.at ? 0 : Math.max(0, Math.min(1, (j.time - item.at) / (item.until - item.at)))
  const [state, tick] = useState({ item, progress: restored })
  const percent = useRef(restored)
  const next = useEffectEvent(advance)
  useEffect(() => {
    percent.current = restored
    tick({ item, progress: restored })
  }, [item])
  useEffect(() => {
    if (!j.playing || j.modal) return
    if (item.op === 'release') {
      j.pause()
      return
    }
    let frame = 0,
      prev = performance.now(),
      published = 0
    function play(now: number) {
      percent.current += (Math.min(100, Math.max(0, now - prev)) * j.speed) / duration(item)
      prev = now
      if (percent.current >= 1) {
        next()
        return
      }
      if (now - published >= 40) {
        tick({ item, progress: percent.current })
        published = now
      }
      frame = requestAnimationFrame(play)
    }
    frame = requestAnimationFrame(play)
    return () => cancelAnimationFrame(frame)
  }, [item, j.playing, j.speed, j.modal])
  const progress = state.item === item ? state.progress : restored
  const time = item.at + (item.until - item.at) * progress
  // Publish a paused task cursor for sharing and for the return stack. Do not
  // drive the whole application or replace the URL on every animation tick.
  useEffect(() => {
    if (!j.playing && j.view.walk && Math.abs(j.time - time) > 1e-8 && item.event === j.event)
      j.walkTo(
        item.event.id,
        stepKey(item),
        j.target,
        (time - item.event.at) / (item.event.end - item.event.at),
      )
  }, [j.playing, time, item])
  return { progress, time }
}

function findWritingRow(r: RequestTrace, t: Target) {
  return r.events.find((e) => e.work && t.token >= e.work[0] && t.token < e.work[1])
}
export function useWalk(j: Journey) {
  const { trace: r, event: e, target: t, view } = j
  const steps = useMemo(() => walkSteps(r, t), [r, t.token, t.layer, t.group, t.rank])
  const index = stepIndex(steps, e, view.walk!, t.query)
  const item = steps[index]
  const step = useMemo(() => {
    if (item.query === undefined || !e.work || t.query < e.work[0] || t.query >= e.work[1]) return item
    return { ...item, query: t.query }
  }, [item, e, t.query])
  const [tab, setTab] = useState<InspectorTab>('数据')
  const [symbol, mark] = useState('')
  const [drawer, expand] = useState(false)
  const [selection, setProbe] = useState<{
    event: ExecutionEvent
    op: Operation
    query?: number
    probe: Probe
  }>()
  const [branch, setBranch] = useState(0)
  const [history, remember] = useState<{ step: WalkStep; target: Target; probe: Probe; fraction: number }[]>(
    [],
  )
  const probe = useMemo(
    () =>
      selection?.event === step.event && selection.op === step.op && selection.query === step.query
        ? selection.probe
        : initialProbe(r, step, t, branch),
    [r, step, t, selection, branch],
  )
  const data = useMemo(() => layerData(r, step, t, probe.branch), [r, step, t, probe.branch])
  const lesson = useMemo(
    () => (data ? mathLesson(r, step, t, data, probe) : systemLesson(r, step, t, probe)),
    [r, step, t, data, probe],
  )
  const stops = useMemo(() => objectHistory(r, t), [r, t])
  const change = (patch: Partial<Probe>) => {
    j.pause()
    setProbe({ event: step.event, op: step.op, query: step.query, probe: { ...probe, ...patch } })
    if (patch.d !== undefined && ['sum', 'qkv', 'store', 'rope'].includes(step.op)) {
      const part =
        step.op === 'store'
          ? (patch.part ?? probe.part)
          : step.op === 'qkv'
            ? Math.max(0, (patch.part ?? probe.part) - 1)
            : step.op === 'rope'
              ? Number(r.model.compressed)
              : Number(!r.model.compressed)
      const width = r.plan.parts[part]?.width ?? r.plan.parts[0].width
      j.select({ dim: patch.d % width, part })
    }
    if (patch.branch !== undefined) setBranch(patch.branch)
    if (
      tab === '源码' &&
      patch.part !== undefined &&
      (step.op === 'qkv' || step.op === 'store' || step.op === 'rope')
    )
      mark(lesson.variables[1 + patch.part][0])
  }
  function show(which: InspectorTab) {
    j.pause()
    setTab(which)
  }
  function bind(name: string) {
    j.pause()
    if (step.op === 'qkv' || step.op === 'store') {
      // Both operations list the input/address first, followed by their selectable vectors.
      const position = lesson.variables.findIndex(([v]) => v === name) - 1
      const count = r.plan.parts.length + Number(step.op === 'qkv')
      if (position >= 0 && position < count) change({ part: position, d: probe.d })
    }
    if (step.op === 'rope' && ['q', 'k', 'q_pe', 'k_pe'].includes(name))
      change({ part: name.startsWith('k') ? 1 : 0, d: probe.d })
    mark(name)
    setTab('源码')
  }
  function move(dest: WalkStep, playing = false, next = t, query?: number, atFraction?: number) {
    const event = dest.event
    const limit = trackedPositions(r, event) - 1
    const target = normalizeTarget(r, next, {
      token: Math.min(next.token, limit),
      query: Math.min(limit, query ?? dest.query ?? next.query),
    })
    mark('')
    expand(false)
    setProbe(undefined)
    j.walkTo(event.id, stepKey(dest), target, atFraction ?? (dest.at - event.at) / (event.end - event.at))
    j.play(playing)
  }
  function jump(i: number, play = false) {
    if (i < 0 || i >= steps.length) {
      j.pause()
      return
    }
    const dest = steps[i]
    const sameQuery = item.event === dest.event && item.query === dest.query
    move(dest, play, t, sameQuery ? step.query : undefined)
  }
  function go(
    event: ExecutionEvent,
    op?: Operation,
    query?: number,
    patch: Partial<Target> = {},
    branch?: number,
    outputRow?: number,
  ) {
    const dest = steps.find((s) => s.event === event && s.op === op) ?? steps.find((s) => s.event === event)
    if (!dest) return
    remember((old) => [...old.slice(-23), { step, target: t, probe, fraction: j.view.fraction }])
    setTab('数据')
    if (branch !== undefined) setBranch(branch)
    move(dest, false, normalizeTarget(r, t, patch), query)
    if (outputRow !== undefined)
      setProbe({ event, op: dest.op, query: dest.query, probe: { ...probe, d: outputRow } })
  }
  function back() {
    const previous = history.at(-1)
    if (!previous) return
    remember(history.slice(0, -1))
    setTab('数据')
    move(previous.step, false, previous.target, previous.step.query, previous.fraction)
    setBranch(previous.probe.branch)
    setProbe({
      event: previous.step.event,
      op: previous.step.op,
      query: previous.step.query,
      probe: previous.probe,
    })
  }
  function pin(patch: Partial<Target>) {
    const next = normalizeTarget(r, t, patch)
    if (
      patch.token !== undefined &&
      e.work &&
      patch.token >= e.work[0] &&
      patch.token < e.work[1] &&
      !['score', 'weight', 'sum', 'index'].includes(step.op)
    )
      next.query = patch.token
    setProbe(undefined)
    j.select(next)
    mark('')
    if (patch.token !== undefined) expand(false)
  }
  function followParent(i: number) {
    const src = steps[i]
    const query = src.event === step.event ? step.query : src.query
    go(src.event, src.op, query)
  }
  function visit(stop: (typeof stops)[number]) {
    const event = eventAt(r, stop.time)
    const task = stop.task === undefined ? null : r.tasks[stop.task]
    const source = steps.find((s) => s.task === task)
    const created = !!event.work && t.token >= event.work[0] && t.token < event.work[1]
    if (source) {
      remember((old) => [...old.slice(-23), { step, target: t, probe, fraction: j.view.fraction }])
      setTab('数据')
      move(source, false, t)
    } else
      go(
        event,
        stop.query === undefined ? undefined : created ? 'store' : 'score',
        created ? t.token : stop.query,
      )
  }
  const read = useMemo(() => nextRead(r, step, t, probe.branch), [r, step, t, probe.branch])
  const nextUse = () => {
    if (read) go(read.event, 'score', read.query)
  }
  const toggle = () => {
    if (j.playing) j.pause()
    else if (index === steps.length - 1) jump(0, true)
    else {
      setTab('数据')
      expand(false)
      mark('')
      j.play(true)
    }
  }
  function advance() {
    let next = index + 1
    // Skipping repeated arithmetic never drops the actual forward event.
    if (step.op === 'prefill' || step.op === 'decode') {
      if (step.brief || (step.op === 'decode' && t.token !== step.query))
        while (steps[next]?.event === step.event) next++
    }
    jump(next, true)
  }
  const writer = useMemo(() => findWritingRow(r, t), [r, t.token])
  const final = useMemo(() => r.events.find((e) => e.work && e.work[1] === r.input.length), [r])
  const finalSpan = final && readSpan(r, final, t)
  const jumpLast =
    !e.state.invalid.length && final && finalSpan && finalSpan.end === r.input.length
      ? () => go(final, 'score', r.input.length - 1)
      : undefined
  const key = useEffectEvent((event: KeyboardEvent) => {
    if (
      j.modal ||
      event.defaultPrevented ||
      (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,summary,dialog'))
    )
      return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      jump(index + (event.key === 'ArrowLeft' ? -1 : 1))
    }
    if (event.key === 'Escape') {
      if (drawer) expand(false)
      else if (tab !== '数据') show('数据')
      else back()
    }
    if (
      event.code === 'Space' &&
      !(event.target instanceof HTMLElement && event.target.matches('button:focus-visible'))
    ) {
      event.preventDefault()
      toggle()
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => key(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return {
    j,
    r,
    e,
    t,
    steps,
    index,
    step,
    probe,
    data,
    lesson,
    tab,
    show,
    symbol,
    bind,
    mark,
    advance,
    item,
    writer,
    jumpLast,
    drawer,
    expand,
    change,
    jump,
    go,
    pin,
    visit,
    followParent,
    stops,
    read,
    nextUse,
    toggle,
    back,
    canBack: history.length > 0,
  }
}
