import * as T from 'three'
import { progress } from '../flow/access'
import type { Task } from '../flow/trace'
import type { Lens } from '../flow/tour'
import { execution, transformer } from './architecture'
import { grouping } from './grouping'
import { dataLayout } from './layout'
import { atmosphere, amber, batch, cyan, group, v } from './geometry'
import { transferAt, type Selection } from './selection'
import type { Equipment } from './server'

export const levels = { model: 3, execution: 2, data: 1, hardware: 0 }
export function stratum(lens: Lens) {
  if (lens === 'overview' || lens === 'side') return null
  if (lens === 'attention') return 'model'
  if (lens === 'tensor' || lens === 'groups') return 'data'
  if (lens === 'chip' || lens === 'network') return 'hardware'
  return lens
}
export type SceneAnchor = keyof ReturnType<typeof assembly>['anchors']

/** Curves have a fixed capacity. Changing a task, lifting a die or opening
 * the stack updates only the points; a transfer has no independent clock. */
function thread(parent: T.Group, tone: string, dashed = false) {
  const points = new Float32Array(3 * 33)
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(points, 3)
  geometry.setAttribute('position', position)
  const cfg = { color: tone, transparent: true, opacity: 0.85 }
  const material = dashed
    ? new T.LineDashedMaterial({ ...cfg, dashSize: 0.092, gapSize: 0.084 })
    : new T.LineBasicMaterial(cfg)
  const line = new T.Line(geometry, material)
  line.frustumCulled = false
  parent.add(line)
  const curve = new T.CubicBezierCurve3()
  const tmp = v()
  const lengths = new T.BufferAttribute(new Float32Array(33), 1)
  geometry.setAttribute('lineDistance', lengths)
  const prev = v()
  function set(start: T.Vector3, end: T.Vector3, height = 0) {
    curve.v0.copy(start)
    curve.v3.copy(end)
    curve.v1.copy(start)
    curve.v2.copy(end)
    if (height) {
      curve.v1.y += height
      curve.v2.y += height
      curve.v1.z += 0.26
      curve.v2.z += 0.26
    } else {
      curve.v1.y += 0.55 * (end.y - start.y)
      curve.v2.y -= 0.55 * (end.y - start.y)
    }
    let sum = 0
    for (let i = 0; i < 33; i++) {
      curve.getPoint(i / 32, tmp)
      position.setXYZ(i, tmp.x, tmp.y, tmp.z)
      if (i && dashed) sum += prev.distanceTo(tmp)
      lengths.setX(i, sum)
      prev.copy(tmp)
    }
    position.needsUpdate = true
    lengths.needsUpdate = true
    return curve
  }
  return { line, set }
}

export function assembly(s: Selection, hw: Equipment, light: boolean) {
  const root = new T.Group()
  const model = transformer(s, light),
    executionLayer = execution(s, light),
    data = dataLayout(s, light)
  const cache = group(root)
  cache.add(data.root)
  const type = s.trace.scenario.model
  const buckets = type === 'full' || type === 'mixed' ? grouping(s, light) : null
  if (buckets) cache.add(buckets.root)
  const world = { model: model.root, execution: executionLayer.root, data: cache }
  root.add(...Object.values(world))
  const treatment = {
    model: atmosphere(world.model, light),
    execution: atmosphere(world.execution, light),
    data: atmosphere(world.data, light),
  }
  const { event: e, trace: r, target: t, info: i } = s
  // Only cast against strata *above* this anchor. The selected surface
  // itself can be an interior cell with several coplanar highlighted marks.
  const occluders = Object.values(world).map((layer) => {
    const array: T.InstancedMesh[] = []
    layer.traverse((o) => {
      if (o instanceof T.InstancedMesh) array.push(o)
    })
    return { layer, array }
  })
  const ray = new T.Raycaster()
  const delta = v()
  function hidden(point: T.Vector3, camera: T.Camera) {
    delta.subVectors(point, camera.position)
    ray.far = delta.length() - 0.04
    delta.normalize()
    if (delta.y > -0.4) return false
    ray.set(camera.position, delta)
    for (const { layer, array } of occluders) {
      const y = layer.position.y
      if (!layer.visible || point.y + 0.81 >= y || camera.position.y <= y) continue
      const u = (y - camera.position.y) / delta.y
      if (Math.abs(camera.position.z + u * delta.z) > 2.72 || Math.abs(camera.position.x + u * delta.x) > 6.5)
        continue
      for (const object of array) {
        if (!object.visible || !object.parent?.visible) continue
        object.updateWorldMatrix(true, false)
        if (ray.intersectObject(object, false).length) return true
      }
    }
    return false
  }
  const rank = t.rank,
    current = hw.station(e.state.engine, rank)
  const anchors = {
    token: v(),
    embed: v(),
    layer: v(),
    head: v(),
    output: v(),
    winner: v(),
    generated: v(),
    weight: v(),
    queue: v(),
    scheduler: v(),
    runner: v(),
    connector: v(),
    member: v(),
    bucket: v(),
    lookup: v(),
    group: v(),
    block: v(),
    page: v(),
    tensor: v(),
    die: v(),
    hbm: v(),
    ram: v(),
    drive: v(),
    nic: v(),
    cpu: v(),
    moving: v(),
    sender: v(),
    receiver: v(),
  }
  const a = anchors
  const contact = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tint: { value: new T.Color(light ? '#31476a' : '#020409') }, falloff: { value: 1 } },
      vertexShader:
        'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 p; uniform vec3 tint; uniform float falloff;
         void main(){
           vec2 delta=max(vec2(0.),abs(p-.5)-vec2(.37,.224));
           float rad=length(delta*vec2(1.6,1.));
           float shadow=.17*exp(-65.*rad*rad)+.3*exp(-298.*rad*rad);
           gl_FragColor=vec4(tint,shadow*falloff);
           #include <colorspace_fragment>
         }`,
    }),
  )
  contact.rotation.x = -Math.PI / 2
  contact.scale.set(17.5 * hw.scale, 10.5 * hw.scale, 1)
  contact.position.set(0.15, -0.68, 0.16)
  root.add(contact)
  for (const body of [...hw.stations.map((s) => s.body), ...hw.replicas]) {
    const shadow = contact.clone()
    shadow.position.set(body.position.x + 0.15, -0.68 * hw.scale, body.position.z + 0.16)
    root.add(shadow)
  }
  contact.visible = false
  const connections = group(root)
  const ties = Array.from({ length: 6 }, (_, k) =>
    thread(connections, k % 2 ? (light ? '#477aa3' : '#7ebafa') : '#e7891b', k % 2 === 1),
  )
  const ends = batch(connections, 18, 'dot')
  const traffic = group(root)
  const channels = Array.from({ length: 12 }, () => thread(traffic, amber))
  const packets = batch(traffic, 360, 'dot')
  const cargo = batch(traffic, 28, 'tile')
  const transport = new T.CubicBezierCurve3()
  const stamp = v()
  function animate(time: number) {
    const currentOp = transferAt(s, time)
    let n = 0
    packets.clear()
    cargo.clear()
    const route = (task: Task, from: T.Vector3, to: T.Vector3, hop = 0) => {
      if (n >= channels.length) return
      const { line, set } = channels[n++]
      const color = task.kind === 'write' ? cyan : amber
      line.material.color.set(color)
      line.visible = true
      const curve = set(from, to, Math.max(0.475, from.distanceTo(to) * 0.185 + 0.42))
      const fraction = progress(task, time)
      const key = 'transfer:' + task.id
      const point = curve.getPoint(fraction, stamp)
      if (currentOp === task && hop === 0) {
        a.moving.copy(point)
        transport.copy(curve)
      }
      line.userData = { action: key, hint: task.name }
      const block = task.kind === 'read' || task.kind === 'h2d' || task.kind === 'write'
      if (block) cargo.add(point.x, point.y + 0.051, point.z, 0.296, 0.173, 0.27, color, key, task.name)
      for (let i = 0; i < 22; i++) {
        const f = fraction - i * 0.008
        if (f < 0) break
        curve.getPoint(f, stamp)
        const w = 0.028 + (1 - i / 22) * (block ? 0.062 : 0.1)
        packets.add(stamp.x, stamp.y, stamp.z, w, w, w, color, key, task.name)
      }
    }
    const active = s.local.filter((k) => time >= k.start && time < k.end)
    for (const task of active) {
      if (task.kind === 'send') {
        const source = hw.station(task.source === 'E' ? 'E' : 'P', rank)
        const destination = hw.station(task.target === 'D' ? 'D' : 'P', rank)
        a.sender.copy(hw.anchor(source, 'NIC'))
        a.receiver.copy(hw.anchor(destination, 'NIC'))
        route(task, a.sender, a.receiver)
      } else if (task.kind === 'collective') {
        if (task.collective === 'EP') {
          // The trace aggregates traffic. Show the possible participant
          // pairs, not an invented packet schedule. Focus one sender at EP 8.
          const n = Math.min(r.scenario.ep, r.plan.rankCount)
          const base = Math.floor(rank / n) * n
          for (let src = base; src < Math.min(base + n, r.plan.rankCount); src++) {
            if (n > 4 && src !== rank) continue
            for (let dst = base; dst < Math.min(base + n, r.plan.rankCount); dst++) {
              if (dst !== src)
                route(
                  task,
                  hw.anchor(hw.station(e.state.engine, src), 'DieAnchor', src),
                  hw.anchor(hw.station(e.state.engine, dst), 'DieAnchor', dst),
                  src === rank ? 0 : 1,
                )
            }
          }
          continue
        }
        const pp = task.collective === 'PP'
        const distance = pp ? r.scenario.tp : 1
        const count = pp ? r.scenario.pp : r.scenario.tp
        const base = pp ? rank % distance : Math.floor(rank / count) * count
        for (let k = 0; k < (pp ? count - 1 : count); k++) {
          const index = base + distance * k
          const dest = base + distance * ((k + 1) % count)
          if (index === dest || dest >= r.plan.rankCount || index >= r.plan.rankCount) continue
          route(
            task,
            hw.anchor(hw.station(e.state.engine, index), 'DieAnchor', index),
            hw.anchor(hw.station(e.state.engine, dest), 'DieAnchor', dest),
            k,
          )
        }
      } else if (task.kind === 'read') route(task, a.drive, a.ram)
      else if (task.kind === 'write') {
        if (task.source === 'HBM') route(task, a.hbm, a.ram)
        else route(task, a.ram, a.drive)
      } else if (task.kind === 'h2d') route(task, a.ram, a.hbm)
    }
    while (n < channels.length) channels[n++].line.visible = false
    packets.commit()
    cargo.commit()
  }
  function update(
    time: number,
    distance: number,
    explode: number,
    modelOpen: number,
    dataOpen: number,
    math: number,
    lens: Lens,
    top: boolean,
    solo: boolean,
    macro = false,
  ) {
    const gap = distance + 0.51 * explode
    hw.spread(explode)
    model.expand(modelOpen, math)
    data.expand(dataOpen)
    data.updatePages(time)
    if (buckets) {
      buckets.root.visible = lens === 'groups'
      data.root.visible = !buckets.root.visible
    }
    const active = stratum(lens)
    for (const [key, obj] of Object.entries(world)) {
      const l = levels[key as keyof typeof world]
      obj.position.y = gap * l
      const occludes = active !== null && l > levels[active]
      const other = active !== null && l !== levels[active]
      obj.visible =
        !solo &&
        !(
          occludes &&
          (top ||
            lens === 'chip' ||
            lens === 'network' ||
            lens === 'groups' ||
            lens === 'tensor' ||
            active === 'hardware')
        )
      if (macro) {
        obj.visible = true
        obj.position.z = -3.24
      } else obj.position.z = 0
      treatment[key as keyof typeof world].value = macro ? 0.83 : other ? 0.81 : 0
    }
    const pin = (out: T.Vector3, p: T.Vector3, o: T.Group) => out.copy(p).multiply(o.scale).add(o.position)
    pin(a.token, model.token, world.model)
    pin(a.layer, model.active, world.model)
    pin(a.output, model.output, world.model)
    pin(a.winner, model.winner, world.model)
    pin(a.generated, model.generated, world.model)
    pin(a.weight, model.weight, world.model)
    pin(a.embed, model.embed, world.model)
    pin(a.head, model.attention, world.model)
    pin(a.queue, executionLayer.queue, world.execution)
    pin(a.scheduler, executionLayer.schedule, world.execution)
    pin(a.runner, executionLayer.runner, world.execution)
    pin(a.connector, executionLayer.connector, world.execution)
    if (buckets) {
      pin(a.member, buckets.from, world.data)
      pin(a.bucket, buckets.to, world.data)
      pin(a.lookup, buckets.table, world.data)
    }
    pin(a.block, data.logical, world.data)
    pin(a.page, data.physical, world.data)
    pin(a.group, data.groupPin, world.data)
    pin(a.tensor, data.partTip, world.data)
    a.die.copy(hw.anchor(current, 'DieAnchor', rank))
    a.hbm.copy(hw.anchor(current, 'HBMAnchor', rank))
    a.cpu.copy(hw.anchor(current, 'CPU'))
    a.ram.copy(hw.anchor(current, 'Host'))
    a.drive.copy(hw.anchor(current, 'SSD'))
    a.nic.copy(hw.anchor(current, 'NIC'))
    a.moving.copy(a.hbm)
    a.sender.copy(hw.anchor(hw.station('P', rank), 'NIC'))
    a.receiver.copy(hw.anchor(hw.station('D', rank), 'NIC'))
    contact.material.uniforms.falloff.value = solo || macro ? 0 : active && active !== 'hardware' ? 0.12 : 1
    connections.visible =
      !solo &&
      !macro &&
      !top &&
      lens !== 'groups' &&
      lens !== 'tensor' &&
      lens !== 'attention' &&
      active !== 'hardware'
    traffic.visible = !solo && !macro
    if (traffic.visible) animate(time)
    if (!connections.visible) return
    const initial = r.prefix.sources[i.block]
    const source = i.ref ? a.hbm : initial === 'SSD' ? a.drive : initial === 'DRAM' ? a.ram : a.hbm
    const resolved = s.preview || i.source !== '未查询'
    ends.clear()
    function join(n: number, start: T.Vector3, end: T.Vector3, visible = true) {
      const route = ties[n]
      if (active && n !== 2 && n !== 4) visible = false
      route.line.userData = {
        action: n === 1 ? 'scheduler' : n === 4 ? 'focus:attention' : n === 5 ? 'connector' : 'track',
        hint: [
          '输入位置与请求队列',
          '调度决策 → 块表',
          '驻留地址 · 非传输',
          '调用模型',
          '当前前向读取的历史状态',
          '传输元数据',
        ][n],
      }
      route.line.visible = visible
      if (!visible) return
      route.set(start, end)
      for (const p of [start, end])
        ends.add(
          p.x,
          p.y,
          p.z,
          0.102,
          0.102,
          0.102,
          n % 2 ? '#488dc8' : amber,
          'track',
          '追踪 #' + (t.token + 1),
        )
    }
    join(0, a.token, a.queue)
    join(1, a.scheduler, a.block)
    join(
      2,
      i.ref ? a.page : a.block,
      source,
      resolved && (!!i.ref || (initial !== 'compute' && (s.preview || e.kind === 'lookup'))),
    )
    join(3, a.runner, a.layer, !!e.work || s.preview)
    join(4, a.tensor, a.runner, s.readsHistory || s.preview)
    join(5, a.connector, a.page, !!i.ref && !!e.state.transferring.length)
    ends.commit()
  }
  return { root, world, anchors, update, traffic, transport, connections, hidden, treatment }
}
export type Space = ReturnType<typeof assembly>
