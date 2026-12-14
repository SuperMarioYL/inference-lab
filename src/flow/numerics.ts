import { bf16Value, sampleBits, seq, type Selection, type WordReader } from '../atlas/address'
import { dot, rotate, softmax } from '../sim/math'
import { visibleTo } from './resources'
import type { ModelPlan, Scenario } from './scenario'

/** Coordinate of a teaching row. The head and layer are global, so changing
 * TP, the page table, the storage mode, or the camera never changes a value. */
export interface Row {
  query: number
  token: number
  layer: number
  head: number
  group: number
  dim: number
}

// Untrained BF16 fixture. Keep the CPU reference at input #134, ID 134,
// L16 V H3 D64. Use a fixed positional phase independent of page packing,
// so equal slot numbers in different blocks need not have identical KV.
function rowCode(tokens: number[], at: number) {
  const id = tokens[at] ?? at + 1
  return id - 1 + 17 * (Math.floor(at / 128) - 1)
}

export function headIndex(p: ModelPlan, c: Scenario, rank: number, head: number) {
  const copies = (p.heads * c.tp) / p.globalHeads
  return Math.floor((rank % c.tp) / copies) * p.heads + head
}

export function blockReader(
  p: ModelPlan,
  c: Scenario,
  tokens: number[],
  block: number,
  stage: number,
): WordReader {
  return (s: Selection) =>
    sampleBits({
      slot: rowCode(tokens, block * c.block + s.slot),
      layer: stage * p.layersPerStage + s.layer,
      head: headIndex(p, c, s.rank, s.head),
      dim: s.dim,
      part: s.part,
    })
}

/** Evaluate a single causal row. Numerical sparsification, visibility and
 * device residency are separate questions. No prompt-square allocation. */
export function evaluateRow(
  c: Scenario,
  p: ModelPlan,
  tokens: number[],
  t: Row,
  rope = false,
  temperature = 1,
) {
  const width = Math.min(128, p.parts[0].width)
  const group = p.groups[t.group]
  const qId = tokens[t.query] ?? 0
  const q = seq(width).map((d) => Math.sin((d + 1) * (qId + 1) * 0.074 + 0.13 * t.layer + 0.03 * t.head))
  const sample = { layer: t.layer, head: t.head, slot: rowCode(tokens, t.token), part: 0, dim: 0 }
  const selectedKey = seq(width).map((d) => bf16Value(sampleBits({ ...sample, dim: d })))
  const qPrime = rope ? rotate(q, t.query) : q
  const kPrime = rope ? rotate(selectedKey, t.token) : selectedKey
  const product = dot(qPrime, kPrime)
  const pair = Math.min(width - 2, t.dim - (t.dim % 2))
  const values: number[] = [],
    scores: number[] = []
  const last = Math.max(t.query, t.token)
  // Without RoPE, this synthetic value generator has 128 possible rows.
  // Evaluate each dot product once. Every position still enters Softmax.
  const dots = new Map<number, number>()
  for (let i = 0; i <= last; i++) {
    sample.slot = rowCode(tokens, i)
    sample.part = 0
    const code = sample.slot & 127
    if (visibleTo(group, i, t.query)) {
      let sum = rope ? undefined : dots.get(code)
      if (sum === undefined) {
        // R(i)q · R(j)k = R(i−j)q · k.
        const query = rope ? rotate(q, t.query - i) : q
        sum = 0
        for (let d = 0; d < width; d++) {
          sample.dim = d
          sum += query[d] * bf16Value(sampleBits(sample))
        }
        if (!rope) dots.set(code, sum)
      }
      scores.push(sum / Math.sqrt(width))
    } else scores.push(-Infinity)
    sample.part = p.parts[1]?.name === 'V' ? 1 : 0
    sample.dim = t.dim
    values.push(bf16Value(sampleBits(sample)))
  }
  if (c.sparse < 100) {
    const sorted = seq(scores.length)
      .filter((i) => Number.isFinite(scores[i]))
      .sort((a, b) => scores[b] - scores[a])
    for (const i of sorted.slice(Math.ceil((sorted.length * c.sparse) / 100))) scores[i] = -Infinity
  }
  const max = Math.max(...scores)
  const weights = Number.isFinite(max) ? softmax(scores, temperature) : scores.map(() => 0)
  const divisor = Number.isFinite(max)
    ? scores.reduce((sum, s) => sum + Math.exp((s - max) / temperature), 0)
    : 0
  const contributions = values.map((v, i) => v * weights[i])
  const result = contributions.reduce((sum, v) => sum + v, 0)
  return {
    q,
    selectedKey,
    qPrime,
    kPrime,
    pair,
    product,
    rope,
    temperature,
    max,
    divisor,
    values,
    scores,
    weights,
    contributions,
    result,
    width,
    weight: weights[t.token],
    score: scores[t.token],
  }
}

// Only the dense teaching model has the explicit K/V readout. Leave
// model-specific compressed states and speculative acceptance as fixtures.
export function sampleNext(c: Scenario, p: ModelPlan, tokens: number[]) {
  const query = tokens.length - 1
  const layer = Math.min(16, p.layers - 1)
  const group = p.groups.find((g) => g.layers.includes(layer))!
  const head = Math.min(3, p.globalHeads - 1)
  const coords = { query, token: query, layer, head, group: group.id, dim: 64 }
  const dense = p.parts[1]?.name === 'V' && ['FA', 'SWA'].includes(group.kind)
  const channel = dense ? evaluateRow(c, p, tokens, coords).result : null
  const last = tokens[query]
  // A traceable one-channel readout and a residual from the previous ID.
  // These fixed coefficients are not a trained language-model head.
  const hidden = Math.sin((last + 1) * 0.071) + Math.cos((query + 1) * 0.19)
  const scores = seq(16).map((i) => {
    const bias = Math.sin((i + 1) * hidden + last * 0.17)
    const scale = Math.cos((i + 1) * 0.71) * 3
    return { id: 300 + i, bias, scale, value: bias + scale * ((channel ?? 1.5) - 1.5) }
  })
  const probabilities = softmax(scores.map((x) => x.value))
  const candidates = scores
    .map((v, i) => ({ ...v, probability: probabilities[i] }))
    .sort((a, b) => b.value - a.value)
  return { coords, channel, hidden, candidates, id: candidates[0].id }
}
export type Readout = ReturnType<typeof sampleNext>
