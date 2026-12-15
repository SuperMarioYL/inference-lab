import { Fragment } from 'react'
import { layerNames } from '../flow/tour'
import { layerOf } from './flow'
import { ArrowRight, Layers, Rotate3D, RotateCcw, Scan, Play } from 'lucide-react'
import type { Journey } from '../flow/useJourney'
import type { Rig } from '../world/useCamera'
import Stage from '../scene/Stage'
import type { GuidePlayback } from './Playback'

export function Spatial({ j, rig, flow }: { j: Journey; rig: Rig; flow: GuidePlayback }) {
  const { beat, motion, pause, seek } = flow
  const transfer = j.view.walk === 'resume'
  const lens = rig.camera?.lens ?? beat.lens
  const reset = () => {
    rig.resume()
    j.reposition()
  }
  const active: Rig = {
    ...rig,
    lens,
    selection: beat.scene,
    manual() {
      pause()
      rig.manual(lens)
    },
    pick(id) {
      pause()
      rig.pick(id, lens)
    },
  }
  const task = beat.task
  const link = beat.via ? [beat.from, beat.via, beat.to] : [beat.from, beat.to]
  const layers = Array.from(new Set(link.map((k) => layerOf[k])))
  return (
    <section className="guide-space" aria-label="三维推理现场" data-kind={beat.kind}>
      <Stage j={j} rig={active} playback={motion} />
      {task && lens === 'hardware' && (
        <output className="guide-transfer">
          第 {task.block! + 1} 块 · {task.kind === 'read' ? '硬盘到主机内存' : '主机内存到显存'}
        </output>
      )}
      <div className="guide-tools">
        <span title="拖动旋转 · 滚轮缩放">
          <Rotate3D />
          拖动旋转
        </span>
        <span className="flow-key">
          <i />
          {beat.kind === 'control' ? '指令' : beat.kind === 'copy' ? '搬运' : '数据'}
          <span>
            {layers.map((layer, k) => (
              <Fragment key={layer}>
                {k > 0 && <ArrowRight />}
                {layerNames[layer]}层
              </Fragment>
            ))}
          </span>
        </span>
        {transfer && (
          <button onClick={() => seek(0, true)}>
            <Play />
            重放搬运
          </button>
        )}
        {lens !== 'overview' && (
          <button
            onClick={() => {
              pause()
              rig.look('overview')
            }}
          >
            <Layers />
            看全景
          </button>
        )}
        <button onClick={reset}>{rig.camera ? <RotateCcw /> : <Scan />}复位镜头</button>
      </div>
    </section>
  )
}
