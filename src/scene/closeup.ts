import * as T from 'three'
import { memory } from './followMemory'
import { computation } from './followCompute'
import { ramp, vec } from './followGeometry'
import type { Equipment } from '../world/server'
import type { FollowPlan } from '../flow/follow'
import type { Shot } from '../flow/useFollow'
import type { Journey } from '../flow/useJourney'

export type Assembly = ReturnType<typeof buildCloseup>
export function buildCloseup(p: FollowPlan, hardware: Equipment, gap: number) {
  const root = new T.Group()
  const store = memory(root, p, hardware)
  const socket = root.position.clone()
  // Lift the address-space detail only after the actual DMA and receipt.
  // The physical HBM stays in place during this magnification.
  const offset = vec(0, gap - socket.y - store.page.y, 2.05)
  const compute = p.consumer ? computation(root, p, store, 2 * gap + store.page.y) : null
  const lift = (u: number) => offset.clone().multiplyScalar(ramp(u, 3, 4.9))
  function place(u: number) {
    root.position.copy(socket).add(lift(u))
    root.updateMatrixWorld()
    store.host.visible = u < 3.25
  }
  return { root, store, compute, lift, place }
}

export function keyframes({ root, store, compute, lift }: Assembly) {
  const { page, ram, disk } = store
  const center = compute?.center ?? page
  const add = (base: T.Vector3, x: number, y: number, z: number) => base.clone().add(vec(x, y, z))
  const targets = [
    add(disk, -0.64, -0.19, 0),
    ram
      .clone()
      .lerp(page, 0.268)
      .add(vec(0, -0.37, 0)),
    ram
      .clone()
      .lerp(page, 0.5)
      .add(vec(0, 0.51, 0)),
    add(page, 0.24, -0.11, -0.04),
    add(page, 0, -0.07, -0.02),
    add(page, 0, 0.477, 0.48),
    add(page, 0.04, 0.452, 1.76),
    add(center, 0, 0.51, 0),
    add(center, 0, 0.19, 0),
    add(center, 0, 0.22, 0.06),
  ].map((v, n) => v.add(root.position).add(lift(n - 1)))
  // Position and sight line share C1-continuous interpolation through the
  // keyframes. Neither is derived from the screen position of a caption.
  const look = new T.CatmullRomCurve3(targets, false, 'catmullrom', 0.42)
  const lens = new T.CatmullRomCurve3(
    [
      [-26, 31, 5.1],
      [-36, 29, 5.72],
      [-7, 30, 5.7],
      [19, 25, 3.64],
      [31, 17, 3.22],
      [17, 14, 4.87],
      [-18, 25, 5.04],
      [-23, 28, 5.26],
      [23, 53, 6.32],
      [-22, 46, 5.93],
    ].map(([yaw, pitch, width]) => vec(yaw, pitch, width)),
    false,
    'catmullrom',
    0.42,
  )
  const target = vec(0, 0, 0),
    pose = vec(0, 0, 0),
    dir = vec(0, 0, 0)
  return (u: number, w: number, h: number) => {
    const t = (u + 1) / 9
    look.getPoint(t, target)
    lens.getPoint(t, pose)
    const a = T.MathUtils.degToRad(pose.x),
      el = T.MathUtils.degToRad(pose.y)
    const span = Math.max(((pose.z * h) / w) * (1 - 0.11 * ramp(u, 6.3, 7)), pose.z * 0.775)
    const distance = span / (2 * Math.tan(Math.PI / 10))
    dir.set(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el))
    const position = dir.multiplyScalar(distance).add(target)
    return { position, target, distance }
  }
}

export function selectCloseup(world: Assembly, ray: T.Raycaster, j: Journey, shot: Shot) {
  const { plan: p, frame: f } = shot
  for (const { object, instanceId, uv } of ray.intersectObject(world.root, true)) {
    let next: T.Object3D | null = object
    let stop: number | undefined, head: number | undefined
    while (next && next.visible) {
      stop ??= next.userData.stop
      head ??= next.userData.head
      next = next.parent
    }
    if (next) continue
    if (head !== undefined && f.u >= 4.35 && f.u < 5.54) {
      const dim =
        uv && object.userData.channels
          ? Math.min(object.userData.channels - 1, Math.floor(uv.x * object.userData.channels))
          : undefined
      return {
        label: `H${head}` + (dim === undefined ? '' : ' · D' + dim) + '　点击追踪',
        activate: () => j.select(dim === undefined ? { head } : { head, dim }),
      }
    }
    if (object.userData.series && instanceId !== undefined) {
      const { values, name } = object.userData.series
      return {
        label: `${name}[${instanceId}] ≈ ${values[instanceId].toFixed(6)}`,
        activate: () => j.select({ dim: instanceId }),
      }
    }
    if (object.userData.weight && instanceId !== undefined && p.row) {
      return {
        label: `第 ${instanceId + 1} 列　α ≈ ${p.row.weights[instanceId].toFixed(7)}`,
        activate: () =>
          j.touring ? j.select({ token: instanceId }) : j.inspectFollow(undefined, instanceId),
      }
    }
    if (stop !== undefined && stop <= p.last && stop >= p.first) {
      const at = stop
      return {
        label: '定位到 ' + p.stops[at - p.first].name,
        activate: () =>
          j.touring
            ? j.inspectTour(at <= 3 ? 'pool' : at <= 5 ? 'tensor' : 'attention')
            : j.tracking.seek(at),
      }
    }
  }
}
