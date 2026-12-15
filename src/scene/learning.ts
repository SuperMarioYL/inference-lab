import { Model, blue, warm, type V3 } from './model'
import { range } from '../sim/cache'
import type { Experiment, Series } from '../sim/experiments'
import type { Head } from '../flow/numerics'
import { matrix } from './details'

/** Queries fan in to shared KV groups. Latent/Indexer layouts have no fictitious pair of full caches. */
export function heads(m: Model, id: string, p: NonNullable<Experiment['layout']>, selected: number) {
  const { count, groups, latent } = p
  m.center = 1.4
  m.angle = 25
  m.yaw = -12
  m.width = 15.3
  m.height = 9.3
  const xs = (i: number, n: number) => 10.45 * ((i + 0.5) / n - 0.5)
  const key = Math.min(count - 1, Math.max(0, selected))
  const group = Math.floor((key * groups) / count)
  for (const i of range(count)) {
    const x = xs(i, count),
      g = Math.floor((i * groups) / count)
    const w = Math.min(1.2, 9 / count)
    m.box('query:' + i, [x, 3.32, 0], [w, 1.03, 0.62], key === i ? warm : blue, 'matte', 0.04)
    if (count <= 16) m.text('query:' + i, [x, 3.34, 0.32], w * 0.84, 0.35, 'Q' + i, '#10273c')
    const end = xs(g, groups)
    m.path(
      'query:' + i,
      [
        [x, 2.8, 0],
        [x, 2.45, 0.15],
        [end, 1.43, 0.18],
        [end, 1, 0],
      ],
      i === key ? warm : g === group ? m.active : m.wire,
      i === key ? 0.045 : 0.015,
    )
  }
  for (let i = 0; i < groups; i++) {
    const w = Math.min(latent ? 4.18 : 2.1, 9.75 / groups)
    const x = xs(i, groups)
    const planes = latent ? ['潜向量', 'RoPE'] : ['K' + i, 'V' + i]
    for (let j = 0; j < 2; j++) {
      const color = group === i ? (j ? m.active : '#b491ff') : m.metal
      const height = latent && j ? 0.3 : 0.84
      const center: V3 = [x, 0.52 - j * 1.08, 0]
      m.box('query:' + Math.floor((i * count) / groups), center, [w, height, 1.23], color, 'matte', 0.036)
      if (groups <= 16)
        m.text(
          'query:' + Math.floor((i * count) / groups),
          [x, center[1], 0.625],
          w * 0.8,
          0.3,
          planes[j],
          i === group || m.light ? '#091324' : m.ink,
        )
      m.plate(
        'query:' + Math.floor((i * count) / groups),
        [x, center[1] + height / 2 + 0.004, 0],
        w,
        1.18,
        color,
        12,
      )
    }
  }
  if (id === 'dsa') {
    const slots = Math.ceil((p.index / p.seq) * 16)
    for (let j = 0; j < 16; j++)
      m.box(
        'dsa',
        [3 + 0.23 * (j % 4), 0.76 - Math.floor(j / 4) * 0.45, 0],
        [0.18, 0.36, 0.73],
        j < slots ? warm : m.wall,
      )
    m.pin('Indexer', 'dsa', [3.6, 0.55, 0], 1, -0.3)
  }
  m.pin(count + ' 个 Q 头', 'query:' + key, [xs(key, count), 3.93, 0], 0, -0.69)
  m.pin(latent ? '共享压缩表示' : groups + ' 组 KV', 'query:' + key, [xs(group, groups), -0.96, 0], 0, 0.92)
}

export function transformer(m: Model, h: Head, t: number, col: number, stage: string) {
  m.center = 1.28
  m.height = 9.8
  m.width = 15.7
  m.yaw = -13
  m.angle = 18
  const panels: [keyof Head, string, string][] = [
    ['embedding', 'Embedding', 'embed'],
    ['normalized', 'RMSNorm', 'norm'],
    ['projected', '多头投影', 'attention'],
    ['residual', '残差相加', 'residual'],
    ['ffn', 'FFN', 'ffn'],
    ['hidden', '层输出', 'model'],
  ]
  const count = h.k.length
  panels.forEach(([k, title, key], i) => {
    const x = (i - 2.5) * 2.31
    const y = 1.58
    matrix(m, h[k], x, y, 0, 1.86, 4.39, i % 2 ? m.active : blue, t, col, 'cell')
    m.pin(title, key, [x, i % 2 ? -0.64 : 3.76, 0.15], 0, i % 2 ? 1.05 : -1.14)
    if (key === stage) {
      for (const s of [-1, 1]) m.box(key, [x + s * 0.983, y, 0.02], [0.024, 4.53, 0.06], warm, 'flat')
    }
    if (i < 5) {
      const py = 3.77 - ((t + 0.5) * 4.39) / count
      m.path(
        'cell:' + t + ':' + col,
        [
          [x - 0.92 + ((col + 0.5) * 1.86) / 8, py, 0.12],
          [x + 0.3, py + 0.08, 0.61],
          [x + 1.42 + ((col + 0.5) * 1.86) / 8, py, 0.12],
        ],
        warm,
        0.021,
      )
    }
  })
}
export function selectionScene(m: Model, rows: Series[], idx: number) {
  m.width = 14.7
  m.height = 9.9
  m.angle = 32
  m.center = 1.55
  m.yaw = -12
  rows.forEach(({ name, values }, r) => {
    const gap = Math.min(1.54, 10.45 / values.length)
    const y = 1.5 + ((rows.length - 1) / 2 - r) * Math.min(3.6, 8 / rows.length)
    const max = Math.max(0.001, ...values.map(Math.abs))
    for (let i = 0; i < values.length; i++) {
      const x = gap * (i - (values.length - 1) / 2),
        id = `bar:${r}:${i}`,
        v = values[i]
      const color = idx === i ? warm : v === 0 ? m.wall : r % 2 ? m.active : blue
      const d = 0.46 + (Math.abs(v) / max) * 1.35
      m.box(id, [x, y, 0], [gap * 0.88, 0.54, d], color, 'matte', 0.06)
      m.plate(id, [x, y + 0.28, 0], gap * 0.85, d, color, 6)
      if (values.length <= 12)
        m.text(
          id,
          [x, y, d / 2 + 0.012],
          gap * 0.82,
          0.35,
          Number(v.toFixed(2)).toString(),
          v === 0 ? m.ink : '#111d29',
        )
      if (r > 0 && v && rows[r - 1].values[i] !== undefined) {
        const top = y + Math.min(3.6, 8 / rows.length) - 0.3
        m.path(
          id,
          [
            [x, top, 0],
            [x, y + 0.3, 0],
          ],
          idx === i ? warm : m.wire,
          0.012,
          false,
          true,
        )
      }
    }
    m.pin(name, 'series:' + r, [-5, y, 0], 0, -0.78)
  })
}
