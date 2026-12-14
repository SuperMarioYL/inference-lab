import { useMemo } from 'react'
import { seq } from '../atlas/address'
import { involvesRank, ms, type RequestTrace, type Task } from './trace'
import type { Journey } from './useJourney'

function layerTasks(r: RequestTrace, rank: number) {
  const rows = seq(r.plan.layers).map(() => ({
    read: [] as Task[],
    wait: [] as Task[],
    compute: [] as Task[],
  }))
  for (const task of r.tasks) {
    if (task.layer === undefined) continue
    const row = rows[task.layer]
    if (task.kind === 'wait') row.wait.push(task)
    else if (task.kind === 'compute') row.compute.push(task)
    else if (
      task.rank !== undefined &&
      involvesRank(
        task,
        Math.floor(task.layer / r.plan.layersPerStage) * r.scenario.tp + (rank % r.scenario.tp),
      )
    )
      row.read.push(task)
  }
  return rows
}
const first = (items: Task[]) => items[0]?.start
const last = (items: Task[]) => items[items.length - 1].end
function progress(items: Task[], t: number) {
  if (!items.length) return 'none'
  return t < first(items) ? 'pending' : t >= last(items) ? 'done' : 'active'
}
export function Pipeline({ j }: { j: Journey }) {
  const { trace: r, time, target } = j
  const byLayer = useMemo(() => layerTasks(r, target.rank), [r, target.rank])
  if (!byLayer[0].read.length) return null
  const picked = byLayer[target.layer]
  const at = (lane: 'read' | 'compute') =>
    byLayer.findIndex((item) => progress(item[lane], time) === 'active')
  const read = at('read'),
    compute = at('compute')
  return (
    <section className="live-layers">
      <div className="inline-spread">
        <b>逐层预读</b>
        <code>
          {read >= 0 ? '读 L' + read : '无读取'}　{compute >= 0 ? '算 L' + compute : '未计算'}
        </code>
      </div>
      {(['read', 'compute'] as const).map((lane) => (
        <div key={lane} className="live-layer-row">
          <small>{lane === 'read' ? '传输' : '计算'}</small>
          <div>
            {byLayer.map((tasks, i) => (
              <button
                key={i}
                aria-pressed={i === target.layer}
                title={
                  tasks[lane].length
                    ? `L${i} · ${ms(first(tasks[lane]))} – ${ms(last(tasks[lane]))}`
                    : '未发起'
                }
                data-status={progress(tasks[lane], time)}
                disabled={!tasks[lane].length}
                aria-label={(lane === 'read' ? '读取层 ' : '计算层 ') + i}
                onClick={() => j.task(tasks[lane][0].id)}
              />
            ))}
          </div>
        </div>
      ))}
      <small>
        L{target.layer}　数据交付 {picked.read.length ? ms(last(picked.read)) : '未交付'}　·　等待{' '}
        {ms(picked.wait.reduce((n, t) => n + t.end - t.start, 0))}
      </small>
      <small>点选任一格定位对应任务。橙色为进行中，绿色为完成，灰色为待执行。</small>
    </section>
  )
}
