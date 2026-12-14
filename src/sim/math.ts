import { range } from './cache'

export function softmax(values: number[], temp = 1) {
  const peak = Math.max(...values)
  const exps = values.map((v) => Math.exp((v - peak) / temp))
  const sum = exps.reduce((a, b) => a + b, 0)
  return exps.map((v) => v / sum)
}
export const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0)
export function rotate(x: number[], pos: number) {
  return x.map((v, i) => {
    const t = pos / Math.pow(10000, (i - (i % 2)) / x.length)
    return v * Math.cos(t) + (i % 2 ? 1 : -1) * x[i ^ 1] * Math.sin(t)
  })
}
export function norm(x: number[]) {
  const rms = Math.sqrt(dot(x, x) / x.length + 1e-6)
  return x.map((v) => v / rms)
}
/** Tiny deterministic, untrained causal attention head. Values are reproducible, not model outputs. */
export function head(tokens: number[], layer: number, temp = 1, window = tokens.length, rope = true) {
  let hidden = tokens.map((id) => range(8).map((d) => Math.sin(id * (d + 1) * 0.718)))
  const embedding = hidden
  const project = (x: number[], seed: number) =>
    x.map((_, i) => x.reduce((s, v, j) => s + v * Math.cos((i + 1) * (j + 1) * seed) * 0.39, 0))
  for (let l = 0; ; l++) {
    const normalized = hidden.map(norm)
    const matrix = (seed: number, rotary: boolean) =>
      normalized.map((row, i) => {
        const projected = project(row, seed + l * 0.29)
        return rotary && rope ? rotate(projected, i) : projected
      })
    const q = matrix(0.52, true),
      k = matrix(0.68, true),
      v = matrix(0.91, false)
    const scores = q.map((row, i) =>
      k.map((col, j) => (j > i || j <= i - window ? -Infinity : dot(row, col) / Math.sqrt(row.length))),
    )
    const weights = scores.map((row) => softmax(row, temp))
    const attention = weights.map((row) =>
      range(8).map((i) => row.reduce((sum, w, j) => sum + w * v[j][i], 0)),
    )
    const residual = hidden.map((row, i) => row.map((n, j) => n + attention[i][j]))
    const ffn = residual.map((row) =>
      project(
        project(norm(row), 0.85).map((x) => x / (1 + Math.exp(-x))),
        1.28,
      ),
    )
    hidden = residual.map((row, i) => row.map((x, j) => x + ffn[i][j]))
    if (l === layer)
      return { embedding, normalized, q, k, v, scores, weights, attention, residual, ffn, hidden }
  }
}
export type Head = ReturnType<typeof head>
export function online(scores: number[], values: number[], chunk: number) {
  let max = -Infinity,
    den = 0,
    num = 0
  const rows = []
  for (let i = 0; i < scores.length; i += chunk) {
    const slab = scores.slice(i, i + chunk)
    const next = Math.max(max, ...slab)
    if (next === -Infinity) continue
    const scale = Math.exp(max - next)
    den *= scale
    num *= scale
    slab.forEach((s, j) => {
      const weight = Math.exp(s - next)
      den += weight
      num += weight * values[i + j]
    })
    max = next
    rows.push({ max, den, num, output: num / den })
  }
  return rows
}
