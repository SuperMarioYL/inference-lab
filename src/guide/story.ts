import { walkSteps, walkTarget, type Operation } from '../debug/steps'
import { configure, replaySettings } from '../flow/scenario'
import { runScenario, eventQuery, type Focus, type RequestTrace, type Task } from '../flow/trace'
import type { Lens } from '../flow/tour'
import type { View } from '../flow/navigation'

// The short path visits decisions in case 3. Resolve them by operation and
// position so adding scheduler events never shifts a lesson to a different row.
export const chapters = [
  { name: '看输入', action: '开始跟踪', op: 'entry', lens: 'overview', focus: 'engine' },
  { name: '查缓存', action: '把缓存取回显存', op: 'lookup', lens: 'hardware', focus: 'pool' },
  { name: '取缓存', action: '计算并保存这个词', op: 'resume', lens: 'hardware', focus: 'pool' },
  { name: '写入显存', action: '看问号怎么用它', op: 'store', lens: 'tensor', focus: 'tensor' },
  { name: '回看前文', action: '选出第一个结果', op: 'sum', lens: 'attention', focus: 'attention' },
  { name: '选结果', action: '接着生成', op: 'choose', lens: 'model', focus: 'logits' },
  { name: '接着写', action: '再问一次，比较计算量', op: 'output', lens: 'model', focus: 'logits' },
  { name: '再问一次', action: '从头再看', op: 'release', lens: 'data', focus: 'pool' },
] as const satisfies readonly { name: string; action: string; op: Operation; lens: Lens; focus: Focus }[]

export type TransferPhase = 'waiting' | 'ready' | Task
export type GuidePoint = { chapter: number; token: number; edited?: boolean }
// A phrase containing 驶回. Offsets in the simulation start at zero.
export const words = [386, 387, 388, 389, 390, 391]
export const start = { chapter: 0, token: 389 }

export function readPoint(q: URLSearchParams): GuidePoint {
  const chapter = chapters.findIndex((c) => c.op === q.get('lesson'))
  const token = Number(q.get('word')) - 1
  return {
    chapter: Math.max(0, chapter),
    token: words.includes(token) ? token : start.token,
    edited: chapters[chapter]?.op === 'release' && q.get('editWord') === '1',
  }
}

export function guideParams(point: GuidePoint) {
  return (
    'lesson=' +
    chapters[point.chapter].op +
    '&word=' +
    (point.token + 1) +
    (point.edited ? '&editWord=1' : '')
  )
}

export function guideView(r: RequestTrace, point: GuidePoint): View {
  const { op, focus } = chapters[point.chapter]
  const target = { ...walkTarget(r), token: point.token }
  const steps = walkSteps(r, target)
  const step = steps.find((s) => {
    if (s.op !== op) return false
    if (op === 'store') return s.query === target.token
    if (op === 'sum') return s.query === r.input.length - 1
    if (op === 'output') return s.event.state.generated.length === r.scenario.output
    return true
  })!
  return {
    step: step.event.id,
    walk: op,
    target: { ...target, query: step.query ?? eventQuery(r, step.event) },
    focus,
    fraction: (step.at - step.event.at) / (step.event.end - step.event.at),
    study: '',
  }
}

// All three runs use the same hardware and teaching weights. In the edit
// experiment the available blocks were saved for the original input.
export function repeatRuns(r: RequestTrace, token: number) {
  const retained = replaySettings(r.scenario, r.plan.pages)
  return {
    cold: runScenario(configure(r.scenario, { local: 0, host: 0, disk: 0 })),
    warm: runScenario(configure(r.scenario, retained)),
    changed: runScenario(configure(r.scenario, { ...retained, rewarmed: false, edits: [token] })),
  }
}
export type RepeatRuns = ReturnType<typeof repeatRuns>
