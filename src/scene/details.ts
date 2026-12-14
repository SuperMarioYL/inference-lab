import { Color } from 'three'
import { Model, warm, type V3 } from './model'
export function matrix(
  m: Model,
  values: number[][],
  x: number,
  y: number,
  z: number,
  w: number,
  height: number,
  color: string,
  selected: number,
  col: number,
  prefix: string,
) {
  const dw = w / values[0].length,
    dh = height / values.length
  const muted = new Color(m.light ? '#e5f0fc' : '#112240'),
    base = new Color(color)
  for (let i = 0; i < values.length; i++)
    for (let j = 0; j < values[i].length; j++) {
      const n = values[i][j]
      const v = Math.min(1, Math.abs(n))
      const tint = base.clone().lerp(muted, 1 - (n === 0 ? 0 : 0.1 + v * 0.9))
      const active = selected === i && (col === -1 || j === col)
      const id = prefix + ':' + i + ':' + j
      const position: V3 = [x + (j + 0.5) * dw - w / 2, y + height / 2 - (i + 0.5) * dh, z]
      m.box(
        id,
        position,
        [dw * 0.95, dh * 0.91, 0.04 + v * 0.17],
        active ? warm : '#' + tint.getHexString(),
        'flat',
      )
    }
}
