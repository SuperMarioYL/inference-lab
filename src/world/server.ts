import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import url from '../../assets/server.glb?inline'
import type { Engine } from '../flow/resources'
import type { RequestTrace } from '../flow/trace'
import { webGL } from '../scene/capability'

/** One read-only library per app. Neither cloned stations nor case changes
 * dispose the shared buffers. Blender empties are the coordinate contract. */
function part(root: T.Object3D, name: string) {
  const part = root.getObjectByName(name)
  if (!part) throw Error('缺少硬件坐标 ' + name)
  return part
}
async function load() {
  if (!webGL) return null
  // Vite inlines this binary, including its normal map, for file://.
  const bin = await (await fetch(url)).arrayBuffer()
  const { scene } = await new GLTFLoader().parseAsync(bin, '')
  for (const name of [
    'Server',
    'Card',
    'AcceleratorBay',
    'CPU',
    'Host',
    'NIC',
    'SSD',
    'HBMAnchor',
    'DieAnchor',
  ])
    part(scene, name)
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    o.material.side = T.FrontSide
    o.material.envMapIntensity = 1.12
    o.receiveShadow = true
    o.castShadow = true
  })
  return scene
}
export const serverAsset = load().catch((error) => {
  console.warn('硬件模型载入失败', error)
  return null
})

function node(asset: T.Object3D, count: number, first: number, engine: string, detail: boolean) {
  const body = part(asset, 'Server').clone()
  const bay = part(body, 'AcceleratorBay').position
  const movable: { object: T.Object3D; travel: number; base: number }[] = []
  const cards: T.Object3D[] = []
  const pick = (o: T.Object3D, id: string, name: string) => {
    o.userData.action = id
    o.userData.hint = name
  }
  const lift = (object: T.Object3D, travel: number) =>
    movable.push({ object, travel, base: object.position.y })
  for (const [name, id, title, delta] of [
    ['DIMM', 'dram', '主机内存 · DRAM', 0.58],
    ['Flash', 'ssd', 'NVMe · 后端存储', 0.46],
    ['Interconnect', 'network', '网络接口与散热', 0.26],
    ['LogicBoard', 'cpu', 'CPU · 主板', 0.09],
    ['Enclosure', 'rack', '服务器托架', -0.4],
  ] as const) {
    const obj = part(body, name)
    pick(obj, id, title)
    lift(obj, delta)
  }
  const cols = count <= 2 ? count : count <= 6 ? Math.ceil(count / 2) : 4
  const rows = Math.ceil(count / cols)
  const size = Math.min(1, 2 / cols, 1 / rows)
  for (let i = 0; i < count; i++) {
    const card = part(asset, 'Card').clone()
    card.position.copy(bay)
    card.position.x += ((i % cols) - (cols - 1) / 2) * 2.78 * size
    card.position.z += (Math.floor(i / cols) - (rows - 1) / 2) * 3.21 * size
    card.scale.setScalar(size)
    const rank = first + i
    const title = (engine === 'M' ? '' : engine + ' · ') + 'Rank ' + rank
    pick(card, 'chip:' + rank, title + ' · 计算封装')
    pick(part(card, 'HBM'), 'hbm:' + rank, title + ' · HBM')
    lift(card, 0.19)
    lift(part(card, 'Retention'), 0.43)
    lift(part(card, 'Compute'), 1.38)
    lift(part(card, 'HBM'), 0.98)
    lift(part(card, 'HBMAnchor'), 0.98)
    lift(part(card, 'DieAnchor'), 1.38)
    body.add(card)
    cards.push(card)
  }
  for (const [name, component] of [
    ['Host', 'DIMM'],
    ['SSD', 'Flash'],
    ['NIC', 'Interconnect'],
    ['CPU', 'LogicBoard'],
  ]) {
    part(body, component).add(part(body, name))
  }
  if (!detail) {
    // On distant nodes only the chassis and the socket silhouettes matter.
    body.traverse((obj) => {
      if (obj instanceof T.Mesh) obj.castShadow = false
    })
  }
  return { body, engine, cards, first, movable }
}

export type Station = ReturnType<typeof node>
export function equipment(asset: T.Object3D, trace: RequestTrace) {
  const root = new T.Group()
  const { scenario: c, plan: p } = trace
  const stations: Station[] = []
  const split = c.deployment === 'epd' || c.deployment === 'pd'
  const perNode = c.deployment === 'cluster' ? Math.min(4, c.tp) : Math.min(8, p.rankCount)
  const copies = split ? (['P', 'D'] as const) : (['M'] as const)
  if (c.deployment === 'epd') stations.push(node(asset, 1, 0, 'E', false))
  const total = Math.ceil(p.rankCount / perNode)
  for (const engine of copies) {
    for (let i = 0; i < total; i++) {
      stations.push(node(asset, Math.min(perNode, p.rankCount - i * perNode), i * perNode, engine, i === 0))
    }
  }
  const cols = Math.min(stations.length, 3)
  const scale = cols === 1 ? 1 : 1.21 / cols
  const rows = Math.ceil(stations.length / cols)
  const replicas: T.Object3D[] = []
  stations.forEach(({ body }, i) => {
    body.scale.setScalar(scale)
    body.position.set(
      ((i % cols) - (cols - 1) / 2) * 14.9 * scale,
      0,
      (0.5 * (rows - 1) - Math.floor(i / cols)) * 6.9 * scale,
    )
    root.add(body)
    for (let dp = 1; dp < c.dp; dp++) {
      // The rear row is a different DP replica. Reuse the meshes but
      // never expose its devices as R17's pages or address space.
      const spare = body.clone()
      if (stations.length * c.dp > 5) {
        for (const name of ['DIMM', 'Interconnect', 'Flash']) part(spare, name).visible = false
      }
      spare.position.copy(body.position)
      spare.position.z -= rows * dp * 6.9 * scale
      spare.scale.copy(body.scale)
      spare.traverse((o) => {
        o.castShadow = false
        o.userData.action = 'replica:' + dp
        o.userData.hint = 'DP ' + dp + ' · 独立请求队列'
      })
      replicas.push(spare)
      root.add(spare)
    }
  })
  function station(engine: Engine | 'E', rank: number) {
    return (
      stations.find((s) => s.engine === engine && rank >= s.first && rank < s.first + s.cards.length) ??
      stations.find((s) => s.engine === engine) ??
      stations[0]
    )
  }
  function anchor(unit: Station, name: string, rank = 0) {
    const obj =
      name === 'HBMAnchor' || name === 'DieAnchor'
        ? (unit.cards[rank - unit.first] ?? unit.cards[0])
        : unit.body
    return part(obj, name).getWorldPosition(new T.Vector3())
  }
  // A station gets independent illumination uniforms, while its glTF
  // buffers, normal texture and static instances share the asset library.
  const materials = new Map<T.Material, T.Material>()
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    if (!materials.has(o.material)) materials.set(o.material, o.material.clone())
    o.material = materials.get(o.material)
  })
  function dispose() {
    for (const material of materials.values()) material.dispose()
  }
  const lifts = stations.flatMap((s) => s.movable)
  function spread(t: number) {
    for (const { object, base, travel } of lifts) object.position.y = base + travel * t
  }
  return { root, stations, station, spread, anchor, scale, replicas, rows, dispose }
}
export type Equipment = ReturnType<typeof equipment>
