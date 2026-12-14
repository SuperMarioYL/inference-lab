import type { Series } from '../sim/experiments'
import { Model, blue, mint, warm } from './model'
export function chart3d(m: Model, rows: Series[], focus: number, selected: number) {
  m.width = 14.2
  m.height = 10
  m.center = 1.2
  m.yaw = 9
  m.angle = 17
  const rowH = 8.64 / rows.length
  rows.forEach(({ name, values }, k) => {
    const y = (rows.length / 2 - 0.5 - k) * rowH + 1.11
    const max = Math.max(...values.map(Math.abs), 1e-8)
    const w = 10.6 / values.length
    const diverge = values.some((x) => x < 0)
    const axis = diverge ? y : y - rowH * 0.3
    m.plate('series:' + k, [0, axis - 0.035, 0], 10.82, 1.65, m.glass, 54)
    m.pin(name, 'series:' + k, [-5.2, y + 0.48 * rowH - 0.37, 0], 0, -0.23)
    values.forEach((v, i) => {
      const height = Math.max(0.04, (Math.abs(v) / max) * rowH * (diverge ? 0.29 : 0.53))
      const x = (i - (values.length - 1) / 2) * w
      const tint =
        i === selected
          ? warm
          : i === focus
            ? '#ffa439'
            : v < 0
              ? '#b6a4fa'
              : [m.active, blue, '#bd98fb', mint][k % 4]
      m.box(
        `bar:${k}:${i}`,
        [x, axis + (Math.sign(v) * height) / 2, 0],
        [Math.min(1.92, w * 0.85), height, 1.12],
        tint,
        'matte',
        0.025,
      )
      if (values.length <= 12)
        m.text(
          `bar:${k}:${i}`,
          [x, axis - 0.17, 0.82],
          Math.min(w * 0.91, 1.6),
          0.34,
          String(Number(v.toFixed(2))),
          m.ink,
        )
    })
  })
}
