import { clamp, seq } from '../atlas/address'
import type { Model } from './model'
export const colors = (light: boolean) =>
  light
    ? {
        ink: '#212322',
        sub: '#475961',
        bed: '#fcfbf8',
        slab: '#e5e8e7',
        dim: '#b4c2c8',
        teal: '#315f72',
        blue: '#496ba4',
        orange: '#b13d20',
        bad: '#9d2646',
      }
    : {
        ink: '#f1eee6',
        sub: '#bcc6cb',
        bed: '#17191b',
        slab: '#31393f',
        dim: '#445762',
        teal: '#a1c8d6',
        blue: '#96ace2',
        orange: '#ff9168',
        bad: '#f98089',
      }

export function line(
  m: Model,
  id: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  pulse = false,
) {
  if (y0 === y1) {
    m.path(
      id,
      [
        [x0, y0, 0.18],
        [x1, y1, 0.18],
      ],
      color,
      pulse ? 0.024 : 0.013,
      pulse,
    )
    return
  }
  const mid = (x0 + x1) / 2
  m.path(
    id,
    [
      [x0, y0, 0.18],
      [mid, y0, 0.18],
      [mid, y1, 0.18],
      [x1, y1, 0.18],
    ],
    color,
    pulse ? 0.024 : 0.013,
    pulse,
  )
}
export function label(
  m: Model,
  id: string,
  x: number,
  y: number,
  value: string,
  color: string,
  maxWidth: number,
  height = 0.32,
  z = 0.12,
) {
  m.tick(
    id,
    [x, y, z],
    Math.min(
      maxWidth,
      Math.max(
        0.25,
        Array.from(value).reduce((len, c) => len + (c.charCodeAt(0) > 255 ? 0.816 : 0.474), 0) * height,
      ),
    ),
    height,
    value,
    color,
  )
}

export function windowAround(n: number, pin: number, width: number) {
  const start = clamp(pin - Math.floor(width / 2), 0, Math.max(0, n - width))
  return seq(Math.min(width, n)).map((i) => i + start)
}
