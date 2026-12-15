import { clamp } from '../atlas/address'
import { lesson } from '../lessons'
import { experiment, metrics, type Params } from '../sim/experiments'
import { activationWindow, headIndex } from './numerics'
import type { RequestTrace, ExecutionEvent } from './trace'
import type { Target } from './inspect'

export function localWindow(trace: RequestTrace, event: ExecutionEvent, target: Target) {
  const tokens = [...trace.input, ...event.state.generated]
  const left = clamp(target.token - 7, 0, Math.max(0, tokens.length - 16))
  const input = tokens.slice(left, left + 16)
  return { input, left, selected: clamp(target.token - left, 0, input.length - 1) }
}

// The 3D model and the numerical inspector share the exact same bounded
// activation slice. No full prompt square matrix is allocated here.
export function projectNumbers(
  id: string,
  trace: RequestTrace,
  event: ExecutionEvent,
  target: Target,
  params: Params,
) {
  const topic = lesson(id)
  if (!topic || ['queue', 'logic', 'memory', 'path', 'head', 'chip', 'cluster'].includes(topic.kind))
    return null
  const w = localWindow(trace, event, target)
  if (w.input.length < 8 && ['blend', 'recompute', 'kvstar', 'esa', 'gsa'].includes(topic.id)) return null
  const linked = [
    'embed',
    'model',
    'norm',
    'ffn',
    'residual',
    'logits',
    'sampling',
    'quant',
    'lora',
  ].includes(id)
  const h = linked
    ? activationWindow(
        w.input,
        target.layer,
        trace.model,
        w.left,
        headIndex(trace.plan, trace.scenario, target.rank, target.head),
      )
    : activationWindow(w.input, target.layer)
  const whole = id === 'prefill' || id === 'decode'
  const perf = topic.kind === 'metrics'
  const data = perf
    ? metrics({ timing: { end: (trace.first ?? trace.end) - trace.start } }, params)
    : experiment(
        topic,
        { 上下文长度: trace.input.length, 查看维度: (target.dim % 8) + 1, ...params },
        { tokens: whole ? trace.input : w.input, compute: trace.recomputed },
        h,
        w.selected,
        target.layer,
      )
  return { ...w, h, linked, whole, perf, data, topic }
}
