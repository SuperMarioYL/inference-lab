import * as T from 'three'
import { v } from './geometry'
import { stratum, levels } from './spatial'
import type { Rig } from './useCamera'
import type { Lens } from '../flow/tour'
import type { Selection } from './selection'
import type { Equipment } from './server'

export type Viewpoint = { position: T.Vector3; target: T.Vector3; fov: number }
export function frame(target: T.Vector3, yaw: number, pitch: number, distance: number, fov = 29): Viewpoint {
  const az = (yaw * Math.PI) / 180,
    el = (pitch * Math.PI) / 180
  const position = v(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
    .multiplyScalar(distance)
    .add(target)
  return { target, position, fov }
}
// A narrower viewport needs more physical separation for projected captions.
export function layerDistance(gap: number, ratio: number) {
  return gap * Math.min(1.66, Math.max(1, 1.34 / ratio))
}
export function spatialView(
  rig: Rig,
  lens: Lens,
  s: Selection,
  hw: Equipment,
  size: { width: number; height: number },
  explode: number,
) {
  const { width, height } = size,
    ratio = width / height
  const level = stratum(lens)
  const wide = ratio > 1.35
  const side = lens === 'side'
  const home = rig.landing && !rig.camera
  const length = layerDistance(rig.gap, ratio) + explode * 0.51
  const top = rig.top
  const tilted = side ? 0 : home ? -27 : -18
  let focus = v(
    home ? 0.86 : 0,
    level ? length * levels[level] : length * 1.5 - (home ? 0.48 : side ? 0.04 : 0.18),
    0.02,
  )
  let pitch = side ? 7.5 : home ? 18 : 15
  let yaw = tilted
  const multi = hw.stations.length > 1
  let w = multi ? 20.2 : home ? 19.13 : 17.28
  let h = length * 3 + (side ? 3.67 : 4.55) + (multi ? 1 : 0)
  if (level === 'hardware') {
    pitch = 34
    yaw = -22
    focus.y = 0.43 + explode * 0.52
    h = multi ? 11.96 : 10.65
    if (hw.replicas.length || hw.rows > 1) {
      focus.z = -hw.rows * (s.trace.scenario.dp - 1) * 3.45 * hw.scale
      h = Math.max(h, 6.9 * hw.scale * hw.rows * s.trace.scenario.dp * 0.71 + 4.66)
      yaw = -12
    }
    if (lens === 'chip') {
      const unit = hw.station(s.event.state.engine, s.target.rank)
      const die = hw.anchor(unit, 'DieAnchor', s.target.rank)
      const ram = hw.anchor(unit, 'Host')
      const copy = s.event.kind === 'wait'
      focus = copy ? die.lerp(ram, 0.44) : die
      focus.y += 0.32
      w = (copy ? 10 : 5.69) * hw.scale
      h = (copy ? 5.49 : 4.07) * hw.scale
      yaw = copy ? 15 : -26
      pitch = copy ? 32 : 40
    }
  }
  if (level === 'execution' || level === 'model' || level === 'data') {
    w = 16.25
    h = level === 'model' ? 6.64 : 5.239
    pitch = level === 'model' ? 23 : 27
    yaw = -10
    if (level === 'model') focus.y += 0.635
    if (lens === 'tensor') {
      focus.x = 3.625
      focus.y += 0.53
      focus.z = 0.86
      w = 9.25
      h = 5.22
      pitch = 34
      yaw = -16
    }
    if (lens === 'attention') {
      w = 11.92
      h = 6.81
      focus.z = 1.35
      pitch = 14
    }
  }
  if (lens === 'groups') {
    pitch = 56
    yaw = -6
    w = 15.2
    h = 8.48
  }
  if (top) {
    pitch = 87.65
    yaw = 0
    h = level === 'hardware' ? 10 : lens === 'groups' ? 8.35 : 6.2
  }
  if (ratio < 1.13 && !level) {
    yaw = side ? 0 : -31
    w = multi ? 20 : home ? 18.4 : 16.15
    if (home) focus.x = 1.55
  }
  if (home && height < 450) h += 1.86
  if (!wide && level && !top && lens !== 'chip' && lens !== 'tensor' && lens !== 'groups') yaw = -21
  const span = Math.max(w / ratio, h)
  const fov = side ? 17 : home ? 28 : 30
  return frame(focus, yaw, pitch, (0.5 * span) / Math.tan((fov * Math.PI) / 360), fov)
}
