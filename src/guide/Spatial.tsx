import { useMemo, useState, useRef } from 'react'
import { Layers, Rotate3D, RotateCcw, Scan, Play } from 'lucide-react'
import type { RequestTrace } from '../flow/trace'
import type { Journey } from '../flow/useJourney'
import { selection, transferAt } from '../world/selection'
import type { Rig } from '../world/useCamera'
import Stage from '../scene/Stage'
import type { EventReplay } from '../world/World'
import { start, type TransferPhase } from './story'

function transferLabel(phase: TransferPhase) {
  if (phase === 'ready') return '搬运完成，已确认'
  if (phase === 'waiting' || phase.block === undefined) return '等待数据交付'
  return '第 ' + (phase.block + 1) + ' 块 · ' + (phase.kind === 'read' ? '硬盘到主机内存' : '主机内存到显存')
}

export function Spatial({
  j,
  rig,
  replay,
  transfer,
  onTransfer,
}: {
  j: Journey
  rig: Rig
  replay?: RequestTrace
  transfer: TransferPhase
  onTransfer: (phase: TransferPhase) => void
}) {
  const scene = useMemo(() => {
    const s = rig.selection
    if (replay) {
      // Show the next request's lookup, before its remaining rows are computed.
      return selection(replay, replay.events.find((e) => e.kind === 'lookup')!, {
        ...s.target,
        query: replay.input.length - 1,
      })
    }
    // Keep the excerpt fixed. Moving the selection should move the orange pin.
    if (s.event.kind === 'entry') return { ...s, inputCenter: start.token }
    if (s.event.kind !== 'resume') return s
    // The wait owns the physical copies. Only the subsequent receipt allows
    // the selected request to use the whole prefix.
    const wait = s.trace.events.find((e) => e.kind === 'wait')!
    return selection(s.trace, wait, s.target)
  }, [rig.selection, replay])
  const status = useRef<HTMLOutputElement>(null)
  const [request, playAgain] = useState<{ scene: typeof scene }>()
  const playback = useMemo<EventReplay | undefined>(() => {
    if (scene.event.kind !== 'wait') return
    let previous: TransferPhase | undefined
    return {
      duration: 6,
      manual: request?.scene === scene,
      update(time, progress) {
        // Only the progress line changes every frame. The scene and the
        // explanation share one update at each recorded transfer boundary.
        status.current?.style.setProperty('--fill', String(progress))
        const phase = progress === 1 ? 'ready' : (transferAt(scene, time) ?? 'waiting')
        if (phase !== previous) {
          previous = phase
          onTransfer(phase)
        }
      },
    }
  }, [scene, request, onTransfer])
  const reset = () => {
    rig.resume()
    j.reposition()
  }
  return (
    <section className="guide-space" aria-label="三维推理现场">
      <Stage j={j} rig={{ ...rig, selection: scene }} playback={playback} />
      {playback && rig.lens === 'hardware' && (
        <output className="guide-transfer" ref={status}>
          {transferLabel(transfer)}
        </output>
      )}
      <div className="guide-tools">
        <span>
          <Rotate3D />
          拖动旋转 · 滚轮缩放
        </span>
        {playback && (
          <button
            onClick={() => {
              reset()
              playAgain({ scene })
            }}
          >
            <Play />
            重放搬运
          </button>
        )}
        {rig.lens !== 'overview' && (
          <button onClick={() => rig.look('overview')}>
            <Layers />
            看全景
          </button>
        )}
        <button onClick={reset}>{rig.camera ? <RotateCcw /> : <Scan />}复位镜头</button>
      </div>
    </section>
  )
}
