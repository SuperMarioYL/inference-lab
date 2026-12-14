import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { V3 } from './model'

export const vec = (...p: V3) => new T.Vector3(...p)
export const mix = T.MathUtils.lerp
export const ramp = (t: number, a: number, b: number) => T.MathUtils.smoothstep(t, a, b)
export const alloy = (color: string, roughness = 0.38, metalness = 0.63) =>
  new T.MeshStandardMaterial({ color, roughness, metalness })
export const ink = (color: string) => new T.MeshBasicMaterial({ color, toneMapped: false })
export const copper = '#ed864a'
export const jade = '#68c2c6'

export function group(parent: T.Object3D, stop?: number) {
  const g = new T.Group()
  if (stop !== undefined) g.userData.stop = stop
  parent.add(g)
  return g
}
export function mesh<G extends T.BufferGeometry, M extends T.Material>(parent: T.Object3D, geo: G, mat: M) {
  const m = new T.Mesh(geo, mat)
  m.castShadow = m.receiveShadow = mat instanceof T.MeshStandardMaterial
  parent.add(m)
  return m
}
export function box<M extends T.Material>(parent: T.Object3D, mat: M, position: V3, size: V3, round = 0) {
  const m = mesh(
    parent,
    round ? new RoundedBoxGeometry(...size, 2, round) : new T.BoxGeometry(...size),
    mat,
  )
  m.position.set(...position)
  return m
}
export function instanced(
  parent: T.Object3D,
  mat: T.Material,
  count: number,
  geometry: T.BufferGeometry = new T.BoxGeometry(),
) {
  const m = new T.InstancedMesh(geometry, mat, count)
  m.frustumCulled = false
  m.receiveShadow = mat instanceof T.MeshStandardMaterial
  parent.add(m)
  return m
}
const dummy = new T.Object3D()
export function instance(
  batch: T.InstancedMesh,
  n: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw = 0,
  roll = 0,
) {
  dummy.position.set(x, y, z)
  dummy.scale.set(w, h, d)
  dummy.rotation.set(0, yaw, roll)
  dummy.updateMatrix()
  batch.setMatrixAt(n, dummy.matrix)
}
export function tube(parent: T.Object3D, path: T.Curve<T.Vector3>, color: T.Material, radius: number) {
  return mesh(parent, new T.TubeGeometry(path, 48, radius, 6), color)
}
export function engraving(
  parent: T.Object3D,
  text: string,
  pos: V3,
  w: number,
  h: number,
  color: string,
  face: 'front' | 'top' = 'front',
) {
  const c = document.createElement('canvas')
  c.height = 96
  c.width = Math.ceil((w / h) * 96)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.font = 'bold 67px Menlo,Consolas,monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text, c.width / 2, 50, c.width - 5)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const label = mesh(
    parent,
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthWrite: false }),
  )
  label.position.set(...pos)
  if (face === 'top') label.rotation.x = -Math.PI / 2
  return label
}
/** Shared materials, geometry and lettering can appear on multiple sheets. */
export function releaseGraph(root: T.Object3D) {
  const resources = new Set<T.Material | T.BufferGeometry | T.Texture>()
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      resources.add(o.geometry)
      resources.add(o.material)
      if (o.material.map) resources.add(o.material.map)
      if (o instanceof T.InstancedMesh) o.dispose()
    }
  })
  resources.forEach((r) => r.dispose())
}
