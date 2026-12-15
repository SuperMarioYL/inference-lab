import { createContext, useContext, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { Journey } from '../flow/useJourney'
import type { Rig } from '../world/useCamera'
import { flowSteps, type Beat } from './flow'
import type { RepeatRuns } from './story'

export type SceneMotion = {
  beat: Beat
  playing: boolean
  advance: (seconds: number) => number
}
type Cursor = {
  chapter: number
  steps: Beat[]
  index: number
  mode: 'all' | 'one' | 'paused' | 'end'
  serial: number
}
export function useGuidePlayback(j: Journey, rig: Rig, runs?: RepeatRuns) {
  const point = j.guide!
  const steps = useMemo(() => flowSteps(rig.selection, point, runs), [rig.selection, point, runs])
  const bar = useRef<HTMLDivElement>(null)
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const chapter = point.chapter
  // Selecting a different word replays the same calculation. A chapter change
  // starts a new sequence; the edit experiment immediately shows its changed row.
  const initial = (prev?: Cursor): Cursor => {
    const same = prev?.chapter === chapter
    const last = reduce || point.edited || (same && !!runs)
    const index = same && !runs ? prev.index : last ? steps.length - 1 : 0
    const mode = reduce ? 'end' : same && prev.mode !== 'all' ? 'one' : 'all'
    return { chapter, steps, index, mode, serial: 0 }
  }
  const [current, set] = useState<Cursor>(() => initial())
  if (current.steps !== steps) set(initial(current))
  const { index, mode, serial } = current
  const beat = current.steps[index]
  const playing = mode === 'one' || mode === 'all'
  const clock = useMemo(() => ({ position: reduce && serial === 0 ? 1 : 0 }), [steps, index, serial])
  const motion = useMemo<SceneMotion>(
    () => ({
      beat,
      playing,
      advance(seconds) {
        if (playing && clock.position < 1) {
          clock.position = Math.min(1, clock.position + seconds / beat.seconds)
          if (clock.position === 1) {
            const next = mode === 'all' && index + 1 < steps.length
            // Ignore a frame from an outgoing selection if the user just sought.
            set((previous) =>
              previous === current
                ? {
                    ...current,
                    index: next ? index + 1 : index,
                    mode: next ? 'all' : 'end',
                    serial: next ? serial + 1 : serial,
                  }
                : previous,
            )
          }
        }
        bar.current?.style.setProperty('--played', String(clock.position))
        return clock.position
      },
    }),
    [current, beat, playing, mode, clock, steps, index, serial],
  )
  function pause() {
    if (playing) set({ ...current, mode: 'paused' })
  }
  function seek(i: number, all = false) {
    if (rig.camera) rig.resume()
    set({ chapter, steps, index: i, mode: all ? 'all' : 'one', serial: serial + 1 })
  }
  function toggle() {
    if (playing) pause()
    else if (mode === 'end' || clock.position === 1) seek(index === steps.length - 1 ? 0 : index + 1, true)
    else {
      if (rig.camera) rig.resume()
      set({ ...current, mode: 'all' })
    }
  }
  return { steps, index, beat, mode, playing, motion, pause, toggle, seek, bar }
}

export type GuidePlayback = ReturnType<typeof useGuidePlayback>
const context = createContext<GuidePlayback | null>(null)
export const PlaybackProvider = context.Provider
export const usePlayback = () => useContext(context)

export function Narration() {
  const flow = usePlayback()
  if (!flow) return null
  const { steps, index, mode, beat, bar, playing, seek, toggle } = flow
  const repeat = mode === 'end' && index === steps.length - 1
  const label = playing ? '暂停演示' : repeat ? '重播本步' : '继续演示'
  return (
    <div className="guide-narration" data-kind={beat.kind}>
      <div className="flow-phases" role="group" aria-label="分段讲解" ref={bar}>
        {steps.map((part, i) => (
          <button
            key={i}
            onClick={() => seek(i)}
            aria-current={i === index ? 'step' : undefined}
            data-past={i < index}
            title={'单独看这一段 · ' + part.name}
          >
            {part.name}
          </button>
        ))}
        <button className="flow-play" onClick={toggle} title={label} aria-label={label}>
          {playing ? <Pause /> : repeat ? <RotateCcw /> : <Play />}
        </button>
      </div>
      <p aria-live="polite" aria-atomic="true">
        {beat.text}
      </p>
    </div>
  )
}
