import { bf16Bits, seq, type WordReader } from '../atlas/address'
import { dot, norm, rotate, softmax, rotation } from '../sim/math'
import { visibleTo } from './resources'
import { isMoe, planModel, preset, type ModelPlan, type Scenario } from './scenario'

/** Positions and layers are zero based. Head is global, independent of TP and page placement. */
export interface Row {
  query: number
  token: number
  layer: number
  head: number
  group: number
  dim: number
}

export function headIndex(p: ModelPlan, c: Scenario, rank: number, head: number) {
  const copies = (p.heads * c.tp) / p.globalHeads
  return Math.floor((rank % c.tp) / copies) * p.heads + head
}

export const hiddenWidth = 8
export const representative = (p: ModelPlan) => Math.min(16, p.layers - 1)
export const embedding = (id: number) => seq(hiddenWidth).map((d) => Math.sin((id + 1) * (d + 1) * 0.718))

// Rows are output coordinates. Keeping the actual weights with the operation makes
// the arithmetic inspector a view of the multiplication, not a second implementation.
function matrix(rows: number, columns: number, seed: number) {
  const scale = Math.sqrt(1.6 / columns)
  return seq(rows).map((i) =>
    seq(columns).map((j) => Math.sin((i + 1.3) * (j + 1.7) * seed + (i - j) * 0.19) * scale),
  )
}
function multiply(weights: number[][], input: number[]) {
  return weights.map((row) => {
    let sum = 0
    for (let d = 0; d < input.length; d++) sum += input[d] * row[d]
    return sum
  })
}
export function linear(input: number[], weights: number[][]) {
  return { input, weights, output: multiply(weights, input) }
}
export type Linear = ReturnType<typeof linear>
const vocab = matrix(16, hiddenWidth, 0.327)
export const vocabulary = (x: number[]) => linear(norm(x), vocab)
const plus = (x: number[], y: number[]) => x.map((v, d) => v + y[d])
const silu = (x: number) => x / (1 + Math.exp(-x))

type Cached = {
  parts: Float32Array[]
  key: Float32Array
  value: Float32Array
}
type Bank = {
  q: number[][][]
  kv: number[][][]
  entries: Cached[]
}

// One KV group and a pair of query heads for the GQA demonstration.
// A compressed head keeps its latent, positional and optional search vectors
// separately. Sparse two-tap projections expand the stored latent on read.
function makeBank(plan: ModelPlan, layer: number, head: number, queries: number): Bank {
  const seed = 0.041 * layer + 0.113 * head
  const width = plan.parts[0].name === 'Latent' ? 128 + (plan.parts[1]?.width ?? 0) : plan.parts[0].width
  return {
    q: seq(queries).map((i) => matrix(width, hiddenWidth, seed + 0.526 + i * 0.201)),
    kv: plan.parts.map((part, i) => matrix(part.width, hiddenWidth, seed + 0.689 + i * 0.241)),
    entries: [],
  }
}
function encode(weights: number[][][], x: number[], angles: number[] | undefined, compressed: boolean) {
  return weights.map((w, i) => {
    const input = multiply(w, x)
    const packed = new Float32Array(input.length)
    if (angles && i === (compressed ? 1 : 0)) {
      for (let d = 0; d < input.length; d += 2) {
        const cos = angles[d],
          sin = angles[d + 1]
        packed[d] = input[d] * cos - input[d + 1] * sin
        packed[d + 1] = input[d] * sin + input[d + 1] * cos
      }
    } else packed.set(input)
    // Finite projected floats, rounded to nearest BF16 with ties to even.
    const bits = new Uint32Array(packed.buffer)
    for (let d = 0; d < packed.length; d++) bits[d] = (bits[d] + 0x7fff + ((bits[d] >>> 16) & 1)) & 0xffff0000
    return packed
  })
}
function unpack(parts: Float32Array[], compressed: boolean): Cached {
  if (!compressed) return { parts, key: parts[0], value: parts[1] }
  const [latent, pos] = parts
  const key = new Float32Array(128 + (pos?.length ?? 0))
  const value = new Float32Array(128)
  for (let i = 0; i < 128; i++) {
    key[i] = 0.75 * latent[i] + 0.25 * latent[128 + i]
    value[i] = 0.75 * latent[256 + i] + 0.25 * latent[384 + i]
  }
  if (pos) key.set(pos, 128)
  return { parts, key, value }
}
function inner(a: number[], b: Float32Array) {
  let sum = 0
  for (let d = 0; d < a.length; d++) sum += a[d] * b[d]
  return sum
}

/** A run owns its numerical rows. Inputs are append-only during generation.
 * Only two layers are memoized. No attention matrix or full-model weights
 * are materialized. Residency is determined by the execution event, never by
 * the presence of an entry in this numerical memo. */
export class TeachingModel {
  #layers = new Map<number, Bank[]>()
  #angles: number[][] = []
  #inputs: number[][] = []
  #outWeights = new Map<number, number[][]>()
  readonly compressed: boolean
  readonly queries: number
  constructor(
    readonly scenario: Scenario,
    readonly plan: ModelPlan,
    readonly tokens: number[],
  ) {
    this.compressed = plan.parts[0].name === 'Latent'
    this.queries = ['gqa', 'q32', 'q235'].includes(scenario.model) ? 2 : 1
  }
  private bank(layer: number, head: number) {
    let banks = this.#layers.get(layer)
    if (!banks) {
      if (this.#layers.size >= 2) this.#layers.delete(this.#layers.keys().next().value!)
      banks = []
      this.#layers.set(layer, banks)
    }
    return (banks[head] ??= makeBank(this.plan, layer, head, this.queries))
  }
  private input(at: number) {
    return (this.#inputs[at] ??= norm(embedding(this.tokens[at])))
  }
  private cache(bank: Bank, at: number, rope = true): Cached {
    if (rope && bank.entries[at]) return bank.entries[at]
    const width = this.plan.parts[this.compressed ? 1 : 0]?.width
    const angles = rope && width ? (this.#angles[at] ??= rotation(at, width)) : undefined
    const row = unpack(encode(bank.kv, this.input(at), angles, this.compressed), this.compressed)
    if (rope) bank.entries[at] = row
    return row
  }
  /** Logical data at a cache coordinate, before any page/layout permutation. */
  blockReader(block: number, stage: number): WordReader {
    const first = block * this.scenario.block
    const base = stage * this.plan.layersPerStage
    let last = -1,
      data: Cached
    return (s) => {
      const at = first + s.slot
      if (at >= Math.max(this.scenario.input.length, this.tokens.length - 1)) return 0
      const head = headIndex(this.plan, this.scenario, s.rank, s.head)
      const id = ((base + s.layer) * this.plan.globalHeads + head) * this.scenario.block + s.slot
      if (id !== last) {
        data = this.cache(this.bank(base + s.layer, head), at)
        last = id
      }
      return bf16Bits(data.parts[s.part][s.dim])
    }
  }
  projections(at: number, layer: number, head: number, branch = 0) {
    const bank = this.bank(layer, head)
    const input = this.input(at)
    const q = linear(input, bank.q[branch])
    const query = this.rotateQuery(q.output, at)
    const kv = bank.kv.map((w) => linear(input, w))
    const cache = this.cache(bank, at)
    return { embedding: embedding(this.tokens[at]), input, q, query, kv, cache }
  }
  private rotateQuery(q: number[], pos: number) {
    return this.compressed ? q.slice(0, 128).concat(rotate(q.slice(128), pos)) : rotate(q, pos)
  }
  /** One actual query. Masking and the optional index selection precede Softmax. */
  row(t: Row, rope = true, temperature = 1, branch = 0) {
    const bank = this.bank(t.layer, t.head)
    const group = this.plan.groups[t.group]
    const q = multiply(bank.q[branch], this.input(t.query))
    const qPrime = rope ? this.rotateQuery(q, t.query) : q
    const width = qPrime.length
    // Only the content channels participate in index search. Position
    // channels are part of the larger attention query, not the index key.
    const indexWidth = this.plan.parts[2]?.width
    const indexQuery = indexWidth ? qPrime.slice(0, indexWidth) : []
    const last = Math.max(t.query, t.token)
    const rows: Cached[] = []
    const scores: number[] = [],
      indexScores: number[] = [],
      values: number[] = []
    const dim = t.dim % (this.compressed ? 128 : width)
    for (let i = 0; i <= last; i++) {
      const cell = (rope && bank.entries[i]) || this.cache(bank, i, rope)
      rows.push(cell)
      values.push(cell.value[dim])
      const allowed = visibleTo(group, i, t.query)
      // The indexer selects candidates before the content dot product.
      const index = cell.parts[2]
      const score = allowed && !index ? inner(qPrime, cell.key) / Math.sqrt(width) : -Infinity
      scores.push(score)
      indexScores.push(allowed && index ? inner(indexQuery, index) / Math.sqrt(index.length) : score)
    }
    if (this.scenario.sparse < 100 || rows[0].parts[2]) {
      const order = seq(scores.length).filter((i) => Number.isFinite(indexScores[i]))
      if (this.scenario.sparse < 100) order.sort((a, b) => indexScores[b] - indexScores[a])
      const count = Math.ceil((order.length * this.scenario.sparse) / 100)
      for (const i of order.slice(count)) scores[i] = -Infinity
      if (rows[0].parts[2])
        for (const i of order.slice(0, count)) scores[i] = inner(qPrime, rows[i].key) / Math.sqrt(width)
    }
    const max = Math.max(...scores)
    const weights = Number.isFinite(max) ? softmax(scores, temperature) : scores.map(() => 0)
    const divisor = Number.isFinite(max)
      ? scores.reduce((s, x) => s + Math.exp((x - max) / temperature), 0)
      : 0
    const output = new Array<number>(rows[0].value.length).fill(0)
    for (let i = 0; i < weights.length; i++) {
      if (!weights[i]) continue
      const v = rows[i].value
      for (let d = 0; d < v.length; d++) output[d] += v[d] * weights[i]
    }
    const contributions = values.map((v, i) => v * weights[i])
    const kPrime = Array.from(rows[t.token].key)
    return {
      q,
      qPrime,
      kPrime,
      selectedKey: kPrime,
      product: dot(qPrime, kPrime),
      pair: Math.min(width - 2, dim - (dim % 2)),
      rope,
      temperature,
      max,
      divisor,
      values,
      scores,
      indexScores,
      weights,
      contributions,
      output,
      result: output[dim],
      width,
      dim,
      weight: weights[t.token],
      score: scores[t.token],
    }
  }

  /** Each selected layer is an independent one-layer example with the same
   * embedding input. Only the designated layer drives the vocabulary. */
  #last?: ReturnType<TeachingModel['compute']>
  forward(query: number, layer = representative(this.plan)) {
    if (this.#last?.query !== query || this.#last.layer !== layer) this.#last = this.compute(query, layer)
    return this.#last
  }
  private compute(query: number, layer: number) {
    const group = this.plan.groups.find((g) => g.layers.includes(layer))!.id
    const x = embedding(this.tokens[query])
    const heads = seq(this.plan.globalHeads * this.queries).map(
      (i) =>
        this.row(
          { query, token: query, layer, group, head: Math.floor(i / this.queries), dim: 0 },
          true,
          1,
          i % this.queries,
        ).output,
    )
    const joined = heads.flat()
    let out = this.#outWeights.get(layer)
    if (!out) {
      out = matrix(hiddenWidth, joined.length, 0.352 + layer * 0.013)
      this.#outWeights.set(layer, out)
    }
    const projection = linear(joined, out)
    const residual = plus(x, projection.output)
    const normalized = norm(residual)
    const router = isMoe(this.scenario.model) ? linear(normalized, matrix(8, 8, 0.931)) : null
    const routes = router
      ? seq(8)
          .sort((a, b) => router.output[b] - router.output[a])
          .slice(0, 2)
      : [0]
    const shares = router ? softmax(routes.map((i) => router.output[i])) : [1]
    const experts = routes.map((id, i) => {
      const seed = 0.063 * layer + id * 0.171
      const gate = linear(normalized, matrix(8, 8, seed + 0.538))
      const up = linear(normalized, matrix(8, 8, seed + 0.721))
      const activated = gate.output.map(silu)
      const down = linear(
        activated.map((v, d) => v * up.output[d]),
        matrix(8, 8, seed + 1.28),
      )
      return { id, gate, up, activated, down, share: shares[i] }
    })
    const ffn = seq(8).map((d) => experts.reduce((sum, e) => sum + e.share * e.down.output[d], 0))
    const hidden = plus(residual, ffn)
    return { query, layer, group, x, heads, projection, residual, normalized, router, experts, ffn, hidden }
  }
  sample(query: number) {
    const layer = this.forward(query)
    const projection = vocabulary(layer.hidden)
    const probabilities = softmax(projection.output)
    const candidates = projection.output
      .map((value, i) => ({ id: 300 + i, value, probability: probabilities[i] }))
      .sort((a, b) => b.value - a.value)
    const head = Math.min(3, this.plan.globalHeads - 1)
    const coords = { query, token: query, layer: layer.layer, group: layer.group, head, dim: 64 }
    const headValue = layer.heads[head * this.queries][coords.dim]
    return { coords, headValue, projection, candidates, id: candidates[0].id }
  }
}
export type Readout = ReturnType<TeachingModel['sample']>

/** Display a small slice. System-linked topics keep the original absolute
 * positions and complete history. Standalone interventions (e.g. swapping
 * two subsequences) run the same weights over a deliberately shorter input. */
export function activationWindow(tokens: number[], layer: number, run?: TeachingModel, first = 0, head = 0) {
  const c = { ...preset(1), input: tokens }
  const model = run ?? new TeachingModel(c, planModel(c), tokens)
  const group = model.plan.groups.find((g) => g.layers.includes(layer))!.id
  const positions = seq(tokens.length).map((i) => i + first)
  const rows = positions.map((query) => model.row({ query, token: query, layer, head, group, dim: 0 }))
  const layers = positions.map((at) => model.forward(at, layer))
  const slice = (v: number[]) => v.slice(0, 8)
  return {
    embedding: layers.map((f) => f.x),
    normalized: layers.map((f) => norm(f.x)),
    q: rows.map((row) => slice(row.qPrime)),
    k: rows.map((row) => slice(row.kPrime)),
    v: positions.map((at) => Array.from(model.projections(at, layer, head).cache.value.slice(0, 8))),
    scores: rows.map((row) => row.scores),
    weights: rows.map((row) => row.weights),
    attention: rows.map((row) => slice(row.output)),
    projected: layers.map((f) => f.projection.output),
    residual: layers.map((f) => f.residual),
    ffn: layers.map((f) => f.ffn),
    hidden: layers.map((f) => f.hidden),
  }
}
export type Head = ReturnType<typeof activationWindow>
