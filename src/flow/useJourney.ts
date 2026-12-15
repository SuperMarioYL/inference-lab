import { walkTarget } from '../debug/steps'
import { guideParams, guideView, type GuidePoint } from '../guide/story'
import { useEffectEvent, useEffect, useMemo, useRef, useState } from 'react'
import { clamp } from '../atlas/address'
import { buildTour, sampleTour, secondFor } from './tour'
import { useFollow } from './useFollow'
import { projectNumbers } from './projection'
import type { Params } from '../sim/experiments'
import {
  attentionRow,
  initialTarget,
  remapTarget,
  positionInBlock,
  normalizeTarget,
  inspectTarget,
  alignEvent,
  firstDifference,
  type Target,
} from './inspect'
import { configure, preset, replaySettings, type Scenario } from './scenario'
import { readRoute, pairedRun, routeHash, type Arm, type Start, type View } from './navigation'
import {
  eventAt,
  eventQuery,
  forwardFor,
  trackedPositions,
  involvesRank,
  focusNames,
  runScenario,
  type Focus,
  type RequestTrace,
} from './trace'
import type { Readout } from './numerics'
import type { ExecutionEvent } from './trace'
import type { Stop } from './lineage'
import { saveState, alignProgress, blockTransfers, positionStatus, readSpan, writesFor } from './access'
import { studyById, studyStep } from './studies'

// Do not count a tab suspension or a slow first WebGL upload as watched
// time. The simulation clock remains an exact projection of the cursor.
export const maxTickMs = 1000 / 30

export type Pose = { position: number[]; target: number[]; fov: number }
type ReturnPoint = { arm: Arm; view: View; pose: Pose | null }
export type Panel = 'data' | 'theory' | 'source' | 'compare' | ''
export type Modal = 'presets' | 'compare' | 'knowledge' | 'help' | 'history' | 'settings' | ''
export function useJourney() {
  const [session, setSession] = useState<Start>(() => readRoute(location.hash, location.pathname))
  const { a, b, view, arm, setup } = session
  const trace = arm === 'B' && b ? b : a
  const other = arm === 'B' ? a : b
  const event = trace.events[view.step]
  const { target, focus } = view
  const limit = trackedPositions(trace, event)
  const [editing, configureSetup] = useState(() => location.hash.startsWith('#setup'))
  const [routeEpoch, newDocument] = useState(0)
  const [modal, open] = useState<Modal>('')
  const [panel, setPanel] = useState<Panel>('')
  const [annotated, annotate] = useState(true)
  const [tracks, expandTracks] = useState(false)
  function inspect(section: Panel) {
    pause()
    setPanel(section)
  }
  const [light, setLight] = useState(true)
  const [playing, play] = useState(false)
  const [speed, rate] = useState(1)
  const tracking = useFollow(trace, view, setSession, speed)
  // A run owns its chapter boundaries. Selecting another rank or tensor
  // coordinate must not move either clock.
  const tour = useMemo(() => {
    const t = initialTarget(trace)
    return buildTour(trace, t.token, t.rank)
  }, [trace])
  const touring = !setup && !view.study && !tracking.shot && view.tour !== undefined
  const seconds = Math.min(tour.duration, view.tour?.seconds ?? 0)
  const sample = sampleTour(tour, seconds, trace)
  const [spread, explode] = useState(false)
  const [notice, say] = useState('')
  const [skipped, recordSkip] = useState<{ arm: Arm; otherStep: number } | null>(null)
  const [camera, move] = useState<{ id: number; restore: Pose | null }>({ id: 0, restore: null })
  const stack = useRef<ReturnPoint[]>([])
  const pose = useRef<Pose | null>(null)
  // The orthographic page and host views unmount while inspecting source-linked diagrams.
  const walkCameras = useRef<Partial<Record<'page' | 'host', { position: number[]; scale: number }>>>({})
  const historyWrite = useRef(-Infinity)
  const [parameters, setParameters] = useState<Params>({})
  const [point, mark] = useState<[number, number]>([0, 0])
  const projection = useMemo(
    () => projectNumbers(view.study, trace, event, target, parameters),
    [view.study, trace, event, target, parameters],
  )
  function tune(name: string, n: number) {
    setParameters((prev) => ({ ...prev, [name]: n }))
    mark([0, 0])
  }
  const [manual, hold] = useState(false)
  const [nodeName, inspectNode] = useState('')
  const [inspectJob, setJob] = useState(17)
  const [byteProbe, previewWord] = useState<{
    bits: number | null
    offset: number
    caption: string
  } | null>(null)
  const [localFile, attach] = useState<{ file: File; layout: string } | null>(null)
  const [taskId, pinTask] = useState<number | null>(null)
  const [saved, savedAt] = useState<Partial<Record<Arm, View>>>({})
  const dif = useMemo(() => (b ? firstDifference(a, b) : null), [a, b])
  const info = useMemo(() => inspectTarget(trace, event, target), [trace, event, target])
  const rotateHeads = view.study !== 'rope' || (parameters.rotation ?? 1) === 1
  const temperature = view.study === 'softmax' ? (parameters.softmaxScale ?? 1) : 1
  const attention = useMemo(
    () =>
      (focus === 'attention' || (focus === 'forward' && !event.verification)) && info.scalar
        ? attentionRow(trace, target, rotateHeads, temperature)
        : null,
    [focus, info.scalar, trace, target, rotateHeads, temperature, event.verification],
  )
  const time = event.at + view.fraction * (event.end - event.at)
  const ops = useMemo(() => blockTransfers(trace, event, target), [trace, event, target.rank, target.layer])
  const status = positionStatus(trace, event, target, info, ops, time)
  const saving = saveState(ops, time)
  const forward = forwardFor(trace, event)
  const access = useMemo(
    () => (forward ? readSpan(trace, forward, target) : undefined),
    [trace, forward, target],
  )
  const writes = useMemo(() => writesFor(trace, event, target.group), [trace, event, target.group])
  const write =
    writes.find((w) => w.ref.block === Math.floor(target.query / trace.scenario.block)) ?? writes[0]
  const sampled =
    event.kind === 'sample' ? trace.readouts[0] : trace.readouts[event.state.generated.length - 1]
  const matching = useMemo(
    () =>
      other
        ? skipped?.arm === arm
          ? { id: skipped.otherStep, skipped: false }
          : alignEvent(event, other)
        : null,
    [other, event, skipped, arm],
  )
  const absent = skipped?.arm ?? (matching?.skipped ? (arm === 'A' ? 'B' : 'A') : null)
  // During playback only publish decisions, then save the exact task
  // position when stopped. Updating history every frame throttles WebKit.
  const savedFraction = playing && !touring ? 0 : view.fraction
  const baseHash = useMemo(
    () =>
      routeHash(
        a,
        b,
        arm,
        {
          step: view.step,
          walk: view.walk,
          fraction: savedFraction,
          follow: tracking.shot?.frame.u,
          tour: touring ? view.tour : undefined,
          focus,
          study: view.study,
          target,
        },
        setup,
      ),
    [
      a,
      b,
      arm,
      view.step,
      view.walk,
      savedFraction,
      focus,
      view.study,
      target,
      setup,
      tracking.shot?.frame.u,
      touring,
      view.tour,
    ],
  )
  const route = setup && !editing ? baseHash.replace('#setup?', '#lab?') : baseHash
  const fragment = session.guide
    ? '#guide?' + guideParams(session.guide)
    : session.returnTo
      ? route + '&' + guideParams(session.returnTo)
      : route
  function guideTo(guide: GuidePoint) {
    setSession({ ...session, guide, view: guideView(a, guide) })
  }
  const custom = useMemo(() => a.scenario.input.some((v, i) => v !== i + 1), [a])
  function reposition(restore: Pose | null = null) {
    move((c) => ({ id: c.id + 1, restore }))
    hold(false)
  }
  function pause() {
    tracking.pause()
    play(false)
  }
  function manualControl() {
    pause()
    hold(true)
  }
  function display(m: Modal) {
    pause()
    open(m)
  }
  function resetInspection() {
    stack.current = []
    walkCameras.current = {}
    say('')
    recordSkip(null)
    inspectNode('')
    setJob(17)
    pinTask(null)
  }
  function useConfig(s: Scenario, editing = true, resetTarget = false) {
    const run = runScenario(s)
    const paired = editing ? undefined : pairedRun(run)
    const first = run.events[1]
    const initial = initialTarget(run)
    if (!resetTarget) {
      initial.token = Math.min(s.input.length - 1, view.target.token)
      if (s.block === trace.scenario.block) initial.preferredSlot = view.target.preferredSlot
    }
    const t = s.model === 'mixed' ? normalizeTarget(run, initial, { group: 1, layer: 4 }) : initial
    setSession({
      a: run,
      b: paired,
      arm: 'A',
      setup: editing,
      view: {
        step: first.id,
        fraction: 0,
        focus: editing ? previewFocus(s) : first.focus,
        target: t,
        study: '',
      },
    })
    pause()
    resetInspection()
    savedAt({})
    attach(null)
    setPanel('')
    reposition()
  }
  function walkTo(step: number, op: string, next: Target, fraction = 0) {
    setSession((s) => ({
      ...s,
      setup: false,
      view: { step, focus: trace.events[step].focus, target: next, fraction, study: '', walk: op },
    }))
  }
  function startWalk() {
    const follow = tracking.shot?.plan.consumer
    const at = follow ?? (setup ? trace.events[1] : event)
    const next = setup && target.token === initialTarget(trace).token ? walkTarget(trace) : target
    pause()
    open('')
    setPanel('')
    resetInspection()
    setSession({
      ...session,
      b: b ?? pairedRun(trace),
      setup: false,
      view: {
        step: at.id,
        focus: at.focus,
        target: next,
        fraction: 0,
        study: '',
        walk: follow ? 'project' : at.kind,
      },
    })
    play(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  }
  function load(id: number) {
    if (view.walk) {
      const a = runScenario(preset(id))
      setSession({
        a,
        b: pairedRun(a),
        arm: 'A',
        setup: false,
        view: {
          step: 1,
          focus: a.events[1].focus,
          target: walkTarget(a),
          fraction: 0,
          study: '',
          walk: 'entry',
        },
      })
      resetInspection()
      setPanel('')
      savedAt({})
      attach(null)
      open('')
      play(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    }
    useConfig(preset(id), true, true)
    open('')
    explode(false)
  }
  function edit(patch: Partial<Scenario>) {
    useConfig(configure(trace.scenario, patch))
  }
  function startTour(practice = false, fromHere = false) {
    pause()
    open('')
    setPanel('')
    resetInspection()
    const clock = fromHere ? secondFor(tour, event.id, view.fraction) : 0
    const { event: next, fraction } = sampleTour(tour, clock, trace)
    const paired = setup ? pairedRun(trace) : b
    setSession({
      ...session,
      setup: false,
      b: paired,
      view: {
        step: next.id,
        fraction,
        focus: next.focus,
        study: '',
        target: fromHere ? target : targetAt(trace, next.id, target),
        tour: { seconds: clock, practice },
      },
    })
    reposition()
    if (!fromHere) explode(false)
    play(!practice && !fromHere)
  }
  function seekTour(s: number, automated = false, practice = view.tour?.practice ?? false) {
    if (!automated) pause()
    const seconds = Math.min(tour.duration, Math.max(0, s))
    const at = sampleTour(tour, seconds, trace)
    if (notice && at.event.id !== event.id) say('')
    if (skipped && at.event.id !== event.id) recordSkip(null)
    setSession((prev) => {
      if ((prev.arm === 'B' ? prev.b : prev.a) !== trace || !prev.view.tour) return prev
      const before = prev.view
      return {
        ...prev,
        view: {
          ...before,
          tour: { seconds, practice },
          fraction: at.fraction,
          step: at.event.id,
          focus: at.event.focus,
          target: at.event.id === before.step ? before.target : targetAt(trace, at.event.id, before.target),
        },
      }
    })
    if (seconds >= tour.duration) play(false)
  }
  function tourStep(dir: 1 | -1) {
    const dest = tour.stops[sample.index + dir]
    seekTour(dest?.at ?? (dir === 1 ? tour.duration : 0))
  }
  function inspectTour(lens: Focus = event.focus) {
    pause()
    push()
    setPanel('data')
    setSession({ ...session, view: { ...view, tour: undefined, focus: lens } })
    reposition()
  }
  function enter() {
    useConfig(trace.scenario, false)
    open('')
    explode(false)
  }
  function toSetup() {
    setPanel('')
    pause()
    open('')
    resetInspection()
    reposition()
    setSession({
      ...session,
      setup: true,
      a: trace,
      b: undefined,
      arm: 'A',
      view: {
        ...view,
        walk: undefined,
        step: 1,
        fraction: 0,
        target: {
          ...view.target,
          token: Math.min(view.target.token, trace.input.length - 1),
          query: trace.input.length - 1,
        },
        focus: previewFocus(trace.scenario),
        tour: undefined,
        follow: undefined,
        study: '',
      },
    })
    savedAt({})
  }
  function blockTarget(block: number) {
    return positionInBlock(target, block, trace.scenario.block, limit)
  }
  function select(patch: Partial<Target>) {
    pause()
    pinTask(null)
    setSession((s) => ({ ...s, view: { ...s.view, target: normalizeTarget(trace, s.view.target, patch) } }))
  }
  function push() {
    stack.current.push({ arm, view, pose: pose.current })
  }
  function drill(lens: Focus, patch: Partial<Target> = {}) {
    pause()
    open('')
    pinTask(null)
    if (lens !== focus || view.study || touring || view.walk) push()
    setSession({
      ...session,
      view: {
        ...view,
        walk: undefined,
        target: normalizeTarget(trace, target, patch),
        focus: lens,
        study: '',
        tour: undefined,
      },
    })
    if (lens !== focus || view.study || touring) reposition()
  }
  function study(id: string, jump = false) {
    const item = studyById(id)
    if (!item) return
    setParameters({})
    mark([0, 0])
    pause()
    open('')
    pinTask(null)
    if (setup) {
      const place = studyStep(trace, item)
      setSession({
        ...session,
        setup: false,
        view: {
          ...view,
          walk: undefined,
          step: place.id,
          fraction: 0,
          focus: item.focus,
          study: id,
          target: targetAt(trace, place.id, target),
        },
      })
      reposition()
      return
    }
    if (!view.study) push()
    const e = jump ? studyStep(trace, item) : event
    if (e !== event) {
      recordSkip(null)
      say('')
    }
    setSession({
      ...session,
      view: {
        ...view,
        walk: undefined,
        tour: undefined,
        step: e.id,
        fraction: jump ? 0 : view.fraction,
        focus: item.focus,
        study: id,
        target: jump ? targetAt(trace, e.id, target) : target,
      },
    })
    reposition()
  }
  const beforeFollow = useRef<{
    view: View
    pose: Pose | null
    panel: Panel
    manual: boolean
    setup: boolean
    editing: boolean
  } | null>(null)
  function followData() {
    beforeFollow.current = { view, pose: pose.current, panel, manual, setup, editing }
    pause()
    open('')
    tracking.begin(setup)
  }
  function exitFollow() {
    const origin = beforeFollow.current
    beforeFollow.current = null
    tracking.exit()
    if (origin) {
      setSession((s) => ({ ...s, setup: origin.setup, view: origin.view }))
      configureSetup(origin.editing)
      setPanel(origin.panel)
      reposition(origin.pose)
      hold(origin.manual)
    } else reposition()
  }
  function inspectFollow(part?: number, token?: number) {
    const shot = tracking.shot
    if (!shot) return
    const { event: at, u, time } = shot.frame
    const lens: Focus =
      u < 2
        ? 'transfer'
        : u < 3.6 || !shot.plan.consumer
          ? 'pool'
          : u < 5.6 || part !== undefined
            ? 'tensor'
            : 'attention'
    tracking.pause()
    push()
    setPanel('data')
    setSession({
      ...session,
      view: {
        focus: lens,
        step: at.id,
        fraction: (time - at.at) / (at.end - at.at),
        study: '',
        target:
          token !== undefined
            ? normalizeTarget(trace, target, { token })
            : part === undefined
              ? target
              : normalizeTarget(trace, target, { part }),
      },
    })
    reposition()
  }
  function back() {
    pause()
    pinTask(null)
    say('')
    if (modal) {
      open('')
      return
    }
    const prev = stack.current.pop()
    if (prev && prev.arm === arm) {
      if (prev.view.follow !== undefined || prev.view.tour) setPanel('')
      setSession({ ...session, view: prev.view })
      reposition(prev.pose)
    } else if (view.study || focus !== event.focus || manual) {
      setSession({ ...session, view: { ...view, focus: event.focus, study: '' } })
      reposition()
    } else if (!setup) toSetup()
  }

  function targetAt(run: RequestTrace, step: number, previous: Target, followQuery = true) {
    const current = run.events[step]
    const last = trackedPositions(run, current) - 1
    const next = run === trace ? previous : remapTarget(trace, run, previous)
    const query = followQuery ? eventQuery(run, current) : Math.min(last, next.query)
    const token = Math.min(next.token, last)
    return token === next.token && query === next.query ? next : { ...next, token, query }
  }
  function seek(id: number, fraction = 0, automated = false, lens?: Focus) {
    if (!automated) pause()
    const index = clamp(id, 0, trace.events.length - 1)
    const e = trace.events[index]
    resetInspection()
    setSession((s) => ({
      ...s,
      view: {
        ...s.view,
        step: index,
        follow: undefined,
        tour: undefined,
        fraction,
        focus: lens ?? e.focus,
        study: '',
        target: targetAt(trace, index, s.view.target, index !== view.step || s.view.focus !== e.focus),
      },
    }))
    if ((lens ?? e.focus) !== focus || manual) reposition()
  }
  function scrub(t: number) {
    const e = eventAt(trace, t)
    seek(e.id, Math.min(0.999, Math.max(0, (t - e.at) / (e.end - e.at))))
  }
  function task(id: number, origin: 'timeline' | 'figure' = 'timeline') {
    const op = trace.tasks[id]
    if (!op) return
    const t = (op.start + op.end) / 2
    const e = eventAt(trace, t)
    const patch: Partial<Target> = {}
    if (op.block !== undefined)
      Object.assign(
        patch,
        positionInBlock(target, op.block, trace.scenario.block, trackedPositions(trace, e)),
      )
    if (op.rank !== undefined && !involvesRank(op, target.rank))
      patch.rank = op.rank + (target.rank % (op.replicas ?? 1))
    if (op.layer !== undefined) patch.layer = op.layer
    const lens =
      op.kind === 'read' || op.kind === 'h2d' || op.kind === 'write'
        ? 'transfer'
        : op.kind === 'send'
          ? 'fleet'
          : e.focus
    pause()
    if (origin === 'figure') push()
    else resetInspection()
    pinTask(id)
    setSession({
      ...session,
      view: {
        step: e.id,
        fraction: (t - e.at) / (e.end - e.at),
        focus: lens,
        study: '',
        target: normalizeTarget(trace, targetAt(trace, e.id, target), patch),
      },
    })
    reposition()
  }
  // A jump from the history is a drill, not a new playhead. Back restores
  // the exact event, sub-event time, selected element and orbit.
  function visit(stop: Stop) {
    pause()
    push()
    open('')
    recordSkip(null)
    say('')
    const op = stop.task === undefined ? null : trace.tasks[stop.task]
    const time = op ? (op.start + op.end) / 2 : stop.time
    const selected = eventAt(trace, time)
    const t = { ...targetAt(trace, selected.id, target) }
    if (stop.query !== undefined) t.query = Math.min(stop.query, trackedPositions(trace, selected) - 1)
    pinTask(stop.task ?? null)
    setSession({
      ...session,
      view: {
        target: t,
        study: '',
        focus: stop.focus,
        step: selected.id,
        fraction: Math.max(0, (time - selected.at) / (selected.end - selected.at)),
      },
    })
    reposition()
  }
  function inspectReadout(previous: ExecutionEvent, pick: Readout) {
    push()
    pause()
    open('')
    pinTask(null)
    const { query, head, layer, group, dim } = pick.coords
    const rank =
      Math.floor(layer / trace.plan.layersPerStage) * trace.scenario.tp +
      Math.floor(head / trace.plan.heads) * Math.max(1, trace.scenario.tp / trace.plan.globalHeads)
    const at = targetAt(trace, previous.id, target)
    setSession({
      ...session,
      view: {
        step: previous.id,
        fraction: 0,
        focus: 'attention',
        study: '',
        target: normalizeTarget(trace, at, {
          layer,
          group,
          rank,
          dim,
          query,
          head: head % trace.plan.heads,
          part: 1,
        }),
      },
    })
    reposition()
  }
  function toggle() {
    if (playing) {
      pause()
      return
    }
    if (touring) {
      seekTour(seconds >= tour.duration ? 0 : seconds, true, false)
      play(true)
      return
    }
    if (view.step === trace.events.length - 1) seek(1)
    else if (view.study || manual || focus !== event.focus) seek(view.step, view.fraction)
    play(true)
  }
  function compare(patch: Partial<Scenario>) {
    const candidate = runScenario(
      configure(trace.scenario, {
        ...patch,
        input: a.scenario.input,
        edits: a.scenario.edits,
        preset: a.scenario.preset,
      }),
    )
    const at = alignEvent(event, candidate)
    const cursor = alignProgress(trace, event, view.fraction, candidate, candidate.events[at.id])
    pause()
    open('')
    resetInspection()
    setPanel('compare')
    savedAt({ A: arm === 'A' ? view : saved.A })
    setSession({
      a,
      b: candidate,
      arm: 'B',
      setup: false,
      view: {
        ...view,
        study: '',
        step: at.id,
        tour: alignedTour(candidate, at.id, cursor.fraction),
        fraction: cursor.fraction,
        target: targetAt(candidate, at.id, target, focus === event.focus),
        focus: focus === event.focus ? candidate.events[at.id].focus : focus,
      },
    })
    if (cursor.skipped) say(`B 跳过了任务「${cursor.skipped}」，停在该步骤的起点。`)
    if (at.skipped) {
      recordSkip({ arm: 'B', otherStep: arm === 'A' ? event.id : alignEvent(event, a).id })
      say(`B 跳过「${event.title}」，画面停在相邻决策。`)
    }
    reposition(pose.current)
  }
  function alignedTour(run: RequestTrace, step: number, fraction: number) {
    if (!touring) return undefined
    const t = initialTarget(run)
    const plan = buildTour(run, t.token, t.rank)
    const paired = plan.stops.find((k) => k.event.id === step && k.kind === sample.cue.kind)
    const sameInstant = paired && paired.fraction === fraction && sample.cue.fraction === view.fraction
    return {
      practice: !!view.tour?.practice,
      seconds: sameInstant ? paired.at : secondFor(plan, step, fraction),
    }
  }
  function switchArm(next: Arm, restore = false) {
    if (!b || next === arm || !matching || !other) return
    pause()
    resetInspection()
    open('')
    savedAt((s) => ({ ...s, [arm]: view }))
    const prev = restore ? saved[next] : undefined
    const cursor = alignProgress(trace, event, view.fraction, other, other.events[matching.id])
    if (!prev && cursor.skipped) say(`${next} 跳过了任务「${cursor.skipped}」，停在该步骤的起点。`)
    const x = prev ?? {
      ...view,
      study: '',
      step: matching.id,
      tour: alignedTour(other, matching.id, cursor.fraction),
      fraction: cursor.fraction,
      target: targetAt(other, matching.id, target, focus === event.focus),
      focus: focus === event.focus ? other.events[matching.id].focus : focus,
    }
    setSession({ ...session, arm: next, view: x })
    if (!prev && matching.skipped) {
      recordSkip({ arm: next, otherStep: event.id })
      say(`${next} 跳过了「${event.title}」，显示邻近事件。`)
    }
    reposition(prev ? null : pose.current)
  }
  function diverge() {
    if (!dif) return
    seek(arm === 'A' ? dif.a : dif.b)
    setPanel('data')
  }
  function changeToken(at = target.token) {
    if (at >= trace.input.length) return
    const edits = a.scenario.edits.includes(at)
      ? a.scenario.edits.filter((i) => i !== at)
      : [...a.scenario.edits, at].sort((x, y) => x - y)
    const a2 = runScenario({ ...a.scenario, edits, rewarmed: false })
    const b2 = b ? runScenario({ ...b.scenario, edits, rewarmed: false }) : undefined
    const current = arm === 'B' ? b2! : a2
    setPanel('data')
    const lookup = current.events.find((e) => e.kind === 'lookup') ?? current.events[1]
    pause()
    resetInspection()
    savedAt({})
    setSession({
      a: a2,
      b: b2,
      arm,
      setup: false,
      view: {
        ...view,
        step: lookup.id,
        tour: undefined,
        fraction: 0,
        focus: 'pool',
        study: '',
        target: { ...view.target, query: current.input.length - 1 },
      },
    })
    reposition()
  }
  function replay() {
    compare(replaySettings(trace.scenario, trace.plan.pages))
  }
  function pick(id: string) {
    const [key, val, arg, extra] = id.split(':')
    const n = Number(val)
    const c = trace.scenario
    if (setup) {
      if (key === 'explode' || key === 'chip' || key === 'rank') explode(!spread)
      else open(key === 'preset' ? 'presets' : 'settings')
      return
    }
    // Re-selecting an open topic or a data note returns to the
    // corresponding request object with its inspector visible.
    if (view.study && (key === view.study || key === 'panel')) {
      drill(focus)
      inspect('data')
      return
    }
    switch (key) {
      case 'value':
        drill('bits', { part: trace.plan.parts[1]?.name === 'V' ? 1 : 0 })
        break
      case 'key':
        drill('tensor', { part: 0 })
        break
      case 'look':
        if (Object.hasOwn(focusNames, val)) drill(val as Focus)
        break
      case 'panel':
        inspect(val === 'source' || val === 'theory' ? val : 'data')
        break
      case 'history':
        display('history')
        break
      case 'position':
        if (n < limit) {
          if (event.kind === 'entry') select({ token: n })
          else drill('pool', { token: n })
        }
        break
      case 'dispatchRank':
        select({ rank: n })
        break
      case 'weight':
        drill('attention', { query: n, token: +arg })
        break
      case 'candidate': {
        setPanel('data')
        const option = sampled?.candidates.find((x) => x.id === n)
        if (option) {
          pause()
          say(
            `ID ${n} · logit ${option.value.toFixed(6)} · p ${(100 * option.probability).toFixed(3)}%${n === sampled.id ? ' · 已选中' : ''}`,
          )
        }
        break
      }
      case 'returnQ': {
        const before = trace.events.findLast(
          (x) => x.id < event.id && x.work?.[1] === sampled?.coords.query + 1,
        )
        if (before && sampled) inspectReadout(before, sampled)
        break
      }
      case 'sampleStep': {
        const sampledAt = trace.events.find(
          (x) => (x.kind === 'first' || x.kind === 'output') && x.state.generated.length > n,
        )
        if (sampledAt && n < event.state.generated.length)
          visit({ event: sampledAt, time: sampledAt.at, focus: 'logits', title: '', detail: '' })
        break
      }
      case 'bar':
        mark([n, +arg])
        break
      case 'series':
        mark([n, 0])
        break
      case 'query':
        mark([0, n])
        break
      case 'sampleCell':
        if (projection) {
          tune('查看维度', +arg + 1)
          select({ token: projection.left + n, dim: +arg })
        }
        break
      case 'node':
        setPanel('data')
        pause()
        inspectNode(val)
        break
      case 'empty':
        setPanel('data')
        pause()
        say(n === 0 ? 'P0 保留为空块。' : `P${n} 在当前组没有映射到 R17。`)
        break
      case 'block':
        if (focus === 'pool' && n === info.block && !view.study) inspect('data')
        else drill('pool', blockTarget(n))
        break
      case 'page':
        drill('tensor', { ...blockTarget(n), group: +arg })
        break
      case 'group':
        if (focus === 'layout' && n === target.group && !view.study) inspect('data')
        else drill('layout', { group: n })
        break
      case 'layer':
        drill('tensor', { group: +arg, layer: n })
        break
      case 'rank':
        if (focus === 'chip') {
          drill('tensor')
          break
        }
        drill('chip', { rank: n })
        break
      case 'bank':
        drill('pool', { rank: n })
        break
      case 'part':
        drill('tensor', { part: n })
        break
      case 'cell':
        drill('bits', {
          head: n,
          token: Math.min(limit - 1, info.block * c.block + Number(arg)),
          dim: +extra,
        })
        break
      case 'head':
        select({ head: n })
        break
      case 'matrix':
        select({ token: n })
        break
      case 'use':
        drill('attention', { query: n })
        break
      case 'moment':
        pause()
        pinTask(null)
        setSession({
          ...session,
          view: {
            ...view,
            fraction: Math.max(0, Math.min(0.99999, (n - event.at) / (event.end - event.at))),
          },
        })
        break
      case 'job':
        setPanel('data')
        setJob(n)
        pause()
        break
      case 'task':
        task(n, 'figure')
        break
      case 'explode':
        explode(!spread)
        pause()
        break
      case 'engine':
      case 'worker':
      case 'scheduler':
      case 'queue':
        if (focus === 'engine' && !view.study) inspect('data')
        else drill('engine')
        setJob(17)
        break
      case 'chip':
        drill(focus === 'chip' ? 'pool' : 'chip')
        break
      case 'board':
        drill('board')
        break
      case 'dram':
      case 'ssd':
      case 'connector':
      case 'transfer':
        drill('transfer')
        break
      case 'hbm':
      case 'pool':
        drill('pool')
        break
      default:
        if (studyById(key)) study(key)
        else if (Object.hasOwn(focusNames, key)) drill(key as Focus)
    }
  }

  useEffect(() => {
    const changed = () => {
      const next = readRoute(location.hash, location.pathname)
      configureSetup(location.hash.startsWith('#setup'))
      beforeFollow.current = null
      tracking.orbit.current = null
      tracking.pause()
      newDocument((n) => n + 1)
      setPanel('')
      attach(null)
      setParameters({})
      mark([0, 0])
      setSession(next)
      pause()
      resetInspection()
      open('')
      savedAt({})
      reposition()
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  useEffect(() => {
    const previous = location.hash
    if (previous === fragment) return
    function publish() {
      if (location.hash !== previous) return
      history.replaceState(null, '', fragment)
      historyWrite.current = performance.now()
    }
    const delay = 150 - (performance.now() - historyWrite.current)
    if (delay <= 0) {
      publish()
      return
    }
    const handle = setTimeout(publish, delay)
    return () => clearTimeout(handle)
  }, [fragment])
  useEffect(() => {
    if (!playing || view.walk) return
    if (touring && !modal) {
      let frame = 0
      let elapsed = seconds
      let previous = performance.now()
      const tick = (now: number) => {
        elapsed += (Math.max(0, Math.min(maxTickMs, now - previous)) * speed) / 1000
        previous = now
        seekTour(elapsed, true, false)
        if (elapsed < tour.duration) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(frame)
    }
    if (view.step === trace.events.length - 1 || modal) {
      play(false)
      return
    }
    // A visible minimum dwell lets a human step through sub-ms decisions.
    // The chart always keeps model milliseconds, independent of playback.
    let frame = 0
    const dwell = Math.min(2800, 950 + Math.sqrt(event.end - event.at) * 540) / speed
    let shown = view.fraction * dwell
    let previous = performance.now()
    function advance(now: number) {
      shown += Math.max(0, Math.min(maxTickMs, now - previous))
      previous = now
      const t = shown / dwell
      if (t >= 1) {
        seek(view.step + 1, 0, true)
        return
      }
      setSession((s) => ({ ...s, view: { ...s.view, fraction: t } }))
      frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed, touring ? null : event, modal, trace, touring, view.walk])
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (tracking.shot) {
      if (e.key === 'Escape') exitFollow()
      if (e.target instanceof HTMLElement && e.target.closest('input,select,summary')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        tracking.step(e.key === 'ArrowLeft' ? -1 : 1)
      }
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLElement && e.target.matches('button:focus-visible'))
      ) {
        e.preventDefault()
        tracking.toggle()
      }
      return
    }
    if (modal) {
      if (e.key === 'Escape') open('')
      return
    }
    if (view.walk) return
    if (e.key === 'Escape') {
      if (panel && !view.study) {
        inspect('')
        return
      }
      back()
      return
    }
    if (
      setup ||
      (e.target instanceof HTMLElement &&
        e.target.closest('select,input,textarea,[contenteditable],dialog,summary'))
    )
      return
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault()
      if (touring) tourStep(e.key === 'ArrowLeft' ? -1 : 1)
      else seek(view.step + (e.key === 'ArrowLeft' ? -1 : 1))
    }
    if (
      e.code === 'Space' &&
      !(e.target instanceof HTMLElement && e.target.matches('button:focus-visible'))
    ) {
      e.preventDefault()
      toggle()
    }
  })
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      onKey(e)
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])
  return {
    guide: session.guide,
    returnTo: session.returnTo,
    guideTo,
    touring,
    tour,
    seconds,
    sample,
    startTour,
    seekTour,
    inspectTour,
    tourStep,
    editing,
    configureSetup,
    tracking,
    followData,
    exitFollow,
    followFromHome: !!beforeFollow.current?.setup,
    inspectFollow,
    routeEpoch,
    panel,
    inspect,
    annotated,
    annotate,
    tracks,
    expandTracks,
    byteProbe,
    previewWord,
    localFile,
    attach,
    setup,
    trace,
    a,
    b,
    other,
    arm,
    event,
    view,
    target,
    focus,
    info,
    time,
    dif,
    matching,
    absent,
    notice,
    modal,
    light,
    setLight,
    playing,
    play,
    walkTo,
    startWalk,
    pause,
    toggle,
    speed,
    rate,
    pose,
    walkCameras,
    camera,
    manual,
    manualControl,
    reposition,
    spread,
    explode,
    inspectJob,
    setJob,
    taskId,
    custom,
    fragment,
    projection,
    attention,
    point,
    mark,
    tune,
    nodeName,
    inspectNode,
    canReturn: !!stack.current.length || !!view.study || focus !== event.focus || manual,
    display,
    changeToken,
    load,
    edit,
    enter,
    toSetup,
    select,
    drill,
    study,
    back,
    seek,
    scrub,
    blockTarget,
    task,
    visit,
    ops,
    status,
    access,
    writes,
    write,
    sampled,
    saving,
    inspectReadout,
    compare,
    switchArm,
    diverge,
    replay,
    pick,
    hasSaved: !!saved[arm === 'A' ? 'B' : 'A'],
  }
}
function previewFocus(s: Scenario): Focus {
  return ['single', 'parallel'].includes(s.deployment) ? 'board' : 'fleet'
}
export type Journey = ReturnType<typeof useJourney>
