export function softmax(values: number[], temp = 1) {
  const peak = Math.max(...values)
  const exps = values.map((v) => Math.exp((v - peak) / temp))
  const sum = exps.reduce((a, b) => a + b, 0)
  return exps.map((v) => v / sum)
}
export const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0)
export function rotation(pos: number, width: number) {
  const angles = new Array<number>(width)
  for (let i = 0; i < width; i += 2) {
    const t = pos / Math.pow(10000, i / width)
    angles[i] = Math.cos(t)
    angles[i + 1] = Math.sin(t)
  }
  return angles
}
export function rotate(x: number[], pos: number) {
  const angles = rotation(pos, x.length)
  return x.map((v, i) => v * angles[i & ~1] + (i % 2 ? 1 : -1) * x[i ^ 1] * angles[i | 1])
}
export function norm(x: number[]) {
  const rms = Math.sqrt(dot(x, x) / x.length + 1e-6)
  return x.map((v) => v / rms)
}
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
