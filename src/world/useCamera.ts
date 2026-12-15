import { useRef, useState, useEffect, useEffectEvent } from 'react'
import type { Lens } from '../flow/tour'
import type { Journey, Pose } from '../flow/useJourney'
import { stratum, type SceneAnchor } from './spatial'
import { useSelection } from './selection'
import { chapters, words } from '../guide/story'

type CameraState = { lens: Lens; top: boolean; orbit: boolean; restore?: Pose; anchor?: SceneAnchor }
type Place = { state: CameraState; pose: Pose }
export function useCamera(j: Journey, landing: boolean) {
  const selection = useSelection(j)
  const [camera, request] = useState<CameraState | null>(null)
  const [gap, setGap] = useState(2.53)
  const trail = useRef<Place[]>([])
  const guide = j.guide && chapters[j.guide.chapter]
  const follow = guide?.lens ?? (j.touring ? j.sample.cue.lens : 'overview')
  const lens = camera?.lens ?? follow
  const top = camera?.top ?? false
  const active = stratum(lens)
  const visible = j.touring || landing || !!guide
  function remember() {
    if (j.pose.current) trail.current.push({ state: { lens, top, orbit: false }, pose: j.pose.current })
    if (trail.current.length > 48) trail.current.shift()
  }
  function look(next: Lens, zenith = false) {
    j.pause()
    remember()
    request({ lens: next, top: zenith, orbit: false })
  }
  function manual(shown: Lens = lens) {
    j.pause()
    if (!visible) {
      j.manualControl()
      return
    }
    if (!camera?.orbit) {
      remember()
      request({ lens: shown, top, orbit: true })
    }
  }
  function resume() {
    trail.current = []
    request(null)
  }
  function back() {
    j.pause()
    const prev = trail.current.pop()
    if (prev) request({ ...prev.state, restore: prev.pose })
    else resume()
  }
  function adjust(distance: number) {
    j.pause()
    if (!camera) request({ lens, top, orbit: false })
    setGap(distance)
  }
  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && visible && !j.modal && camera) {
      e.stopImmediatePropagation()
      back()
    }
  })
  useEffect(() => {
    const key = (e: KeyboardEvent) => escape(e)
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
  function pick(id: string, shown: Lens = lens) {
    if (!id) return
    if (!visible) {
      j.pick(id)
      return
    }
    const [key, a, b] = id.split(':')
    const n = Number(a)
    if (key === 'focus') return look(a as Lens)
    if (guide && key === 'anchor') {
      if (camera?.anchor === a) return look(shown)
      remember()
      request({ lens: shown, top: false, orbit: false, anchor: a as SceneAnchor })
      return
    }
    if (j.guide && (key === 'token' || key === 'key') && words.includes(n)) {
      j.guideTo({ ...j.guide, token: n })
      return
    }
    if (landing || j.guide) {
      if (['dram', 'ssd', 'chip', 'cpu', 'rack', 'hbm', 'network'].includes(key)) look('hardware')
      else if (
        [
          'token',
          'layer',
          'embed',
          'logits',
          'head',
          'moe',
          'track',
          'attention',
          'qkv',
          'rope',
          'norm',
          'ffn',
          'residual',
        ].includes(key)
      )
        look('model')
      else if (j.guide && ['slice', 'strand', 'bits'].includes(key)) look('tensor')
      else if (['block', 'group', 'slice', 'strand', 'empty', 'bits'].includes(key)) look('data')
      else look('execution')
      return
    }
    if (key === 'detail') return j.inspectTour(j.event.focus)
    if (key === 'advance') return j.tourStep(1)
    if (key === 'track') return look('side')
    if (key === 'token' || key === 'key') {
      j.select({ token: n })
      return look(key === 'token' ? 'side' : 'attention')
    }
    if (key === 'block') {
      j.select({ ...j.blockTarget(n), group: +b })
      return look(lens === 'data' ? 'tensor' : 'data')
    }
    if (key === 'bucket') {
      j.select({ group: n })
      return
    }
    if (key === 'member') {
      j.select({ layer: n })
      return
    }
    if (key === 'group') {
      j.select({ group: n })
      return look(['full', 'mixed'].includes(j.trace.scenario.model) ? 'groups' : 'data')
    }
    if (key === 'slice') {
      j.select({ layer: n, part: +b })
      return look('tensor')
    }
    if (key === 'strand') {
      j.select({ part: n, head: +b })
      return look('tensor')
    }
    if (key === 'layer') {
      j.select({ layer: n })
      return look('model')
    }
    if (key === 'head') {
      j.select({ head: n })
      return look('attention')
    }
    if (key === 'part') {
      j.select({ part: n })
      return look('tensor')
    }
    if (key === 'hbm' || key === 'chip') {
      j.select({ rank: n })
      return look(key === 'hbm' ? 'data' : 'chip')
    }
    if (key === 'runner') {
      j.select({ rank: n })
      return look('execution')
    }
    if (key === 'rack') {
      j.pause()
      j.explode(!j.spread)
      return
    }
    if (key === 'replica') return j.study('dp')
    if (key === 'network') return lens === 'network' ? j.study('collective') : look('network')
    if (key === 'transfer') return j.inspectTour('transfer')
    if (key === 'dram' || key === 'ssd' || key === 'cpu') {
      if (active !== 'hardware') return look('hardware')
      return j.inspectTour(key === 'cpu' ? 'engine' : 'transfer')
    }
    if (key === 'bits' || key === 'logits' || key === 'attention') return j.inspectTour(key)
    if (key === 'job' || key === 'scheduler') {
      j.inspectTour('engine')
      j.setJob(key === 'job' ? n : 17)
      return
    }
    if (key === 'connector' || key === 'store') return j.inspectTour('transfer')
    if (key === 'manager' || key === 'empty') return j.inspectTour('pool')
    if (key === 'media') return j.study('ec')
    if (key === 'qkv') return j.study('attention')
    j.study(key)
  }
  return {
    selection,
    guide,
    camera,
    lens,
    top,
    active,
    visible,
    landing,
    gap,
    look,
    manual,
    resume,
    back,
    adjust,
    pick,
    canReturn: !!camera,
  }
}
export type Rig = ReturnType<typeof useCamera>
