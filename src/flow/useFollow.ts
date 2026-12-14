import { useEffect, useMemo, useState, useRef, type Dispatch, type SetStateAction } from 'react'
import { buildFollow, findCopy, sampleFollow } from './follow'
import type { Pose } from './useJourney'
import type { RequestTrace } from './trace'
import type { Start, View } from './navigation'
import { webGL } from '../scene/capability'

type Motion = { to: number; step: boolean }

/** Only the explanatory cursor moves here. The original request cursor
 * and orbit are kept intact for an exact return to the referring figure. */
export function useFollow(
  trace: RequestTrace,
  view: View,
  setSession: Dispatch<SetStateAction<Start>>,
  speed: number,
) {
  const { target, follow } = view
  const copy = useMemo(() => (webGL ? findCopy(trace, target) : undefined), [trace, target])
  const enabled = follow !== undefined && !view.study
  const plan = useMemo(
    () => (enabled && copy ? buildFollow(trace, target, copy) : undefined),
    [trace, target, copy, enabled],
  )
  const frame = plan ? sampleFollow(plan, follow!) : null
  const [motion, move] = useState<Motion | null>(null)
  const [resetId, reset] = useState(0)
  const orbit = useRef<Pose | null>(null)
  const u = frame?.u ?? 0
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  function update(at: number | undefined) {
    setSession((s) => ({ ...s, view: { ...s.view, follow: at } }))
  }
  function begin(explicit = false) {
    if (!copy) return
    orbit.current = null
    setSession((s) => ({
      ...s,
      setup: false,
      view: {
        ...s.view,
        focus: s.setup ? trace.events[1].focus : s.view.focus,
        study: '',
        follow: copy.first,
      },
    }))
    if (explicit || !reduced()) move({ to: copy.consumer ? 8 : 3, step: false })
  }
  function pause() {
    move(null)
  }
  function exit() {
    pause()
    orbit.current = null
    update(undefined)
  }
  function recenter() {
    orbit.current = null
    reset((n) => n + 1)
  }
  function scrub(at: number) {
    if (!plan) return
    pause()
    update(Math.min(plan.last, Math.max(plan.first, at)))
  }
  function seek(at: number) {
    if (!plan) return
    const dest = Math.min(plan.last, Math.max(plan.first, at))
    if (reduced() || Math.abs(dest - u) < 0.002) scrub(dest)
    else move({ to: dest, step: true })
  }
  function step(dir: 1 | -1) {
    const from = motion?.step ? motion.to : u
    seek(dir === 1 ? Math.floor(from + 0.001) + 1 : Math.ceil(from - 0.001) - 1)
  }
  function replay() {
    if (!plan) return
    recenter()
    update(plan.first)
    move({ to: plan.last, step: false })
  }
  function toggle() {
    if (!plan) return
    if (motion) {
      pause()
      return
    }
    if (u >= plan.last) return replay()
    move({ to: plan.last, step: false })
  }
  useEffect(() => {
    if (!motion || !plan) return
    let id = 0,
      previous = performance.now(),
      elapsed = 0
    const { to, step } = motion
    const from = u,
      dist = to - from
    const duration = step ? Math.min(5600, Math.max(500, Math.abs(dist) * 1380)) : Math.abs(dist) * 3950
    function advance(now: number) {
      elapsed += Math.min(1000 / 30, Math.max(0, now - previous)) * speed
      previous = now
      const p = Math.min(1, elapsed / Math.max(duration, 1))
      const portion = step ? p * p * (3 - 2 * p) : p
      update(p === 1 ? to : from + dist * portion)
      if (p === 1) move(null)
      else id = requestAnimationFrame(advance)
    }
    id = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(id)
  }, [plan, motion, speed])
  return {
    duration: Math.round(((copy?.consumer ? 8 : 3) - (copy?.first ?? 0)) * 3.95),
    available: !!copy,
    shot: plan && frame ? { plan, frame } : null,
    begin,
    exit,
    toggle,
    pause,
    seek,
    step,
    scrub,
    moving: !!motion,
    resetId,
    recenter,
    replay,
    orbit,
  }
}
export type Follow = ReturnType<typeof useFollow>
export type Shot = NonNullable<Follow['shot']>
