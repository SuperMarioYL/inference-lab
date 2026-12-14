import * as T from 'three'
import { progress } from '../flow/access'
import type { FollowPlan, FollowFrame } from '../flow/follow'
import type { Equipment } from '../world/server'
import {
  alloy,
  box,
  copper,
  engraving,
  group,
  ink,
  instance,
  instanced,
  jade,
  mesh,
  mix,
  ramp,
  tube,
  vec,
} from './followGeometry'
import type { V3 } from './model'

/** One head is a physical-depth slice of the teaching view. NHD can
 * interleave heads in memory, so this is a logical cut, not an allocation. */
function headSheet(parent: T.Group, kind: 'K' | 'V', h: number, p: FollowPlan) {
  const { target: t } = p
  const plate = group(parent, 5)
  plate.userData.head = h
  const chosen = t.head === h
  const color = kind === 'K' ? copper : jade
  const sign = kind === 'K' ? -1 : 1
  const top = alloy(chosen ? (sign < 0 ? '#975130' : '#285c60') : '#43535b', 0.35, 0.44)
  box(plate, top, [0, 0, 0], [0.584, 0.023, 0.789], 0.007)
  box(plate, chosen ? ink(color) : alloy('#99a7aa'), [0, 0.001, 0.395], [0.563, 0.009, 0.002])
  const marks = instanced(plate, ink(chosen ? color : '#7d959e'), 12)
  for (let k = 0; k < 12; k++) instance(marks, k, (k - 5.5) * 0.044, 0.012, 0.37, 0.034, 0.002, 0.012)
  // Mark each real head at its exposed edge in the separated stack.
  const tab = group(plate)
  const offset = sign * 0.294
  tab.position.set(offset, 0, 0.29)
  box(tab, alloy('#253039'), [sign * 0.046, 0, 0], [0.1, 0.014, 0.151], 0.004)
  engraving(tab, 'H' + h, [sign * 0.047, 0.008, 0], 0.078, 0.068, chosen ? color : '#d2dddf', 'top')
  if (!chosen) {
    const bank = instanced(plate, alloy('#688696', 0.33, 0.4), 16)
    for (let n = 0; n < 16; n++) instance(bank, n, (n - 7.5) * 0.034, 0.012, 0, 0.027, 0.002, 0.71)
  }
  if (chosen) {
    const mat = new T.ShaderMaterial({
      uniforms: {
        accent: { value: new T.Color(color) },
        rows: { value: p.kg.s.block },
        columns: { value: p.kg.part.width },
        slot: { value: p.k.slot },
        channel: { value: t.dim },
      },
      vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `varying vec2 vUv;
     uniform float rows,columns,slot,channel;
     uniform vec3 accent;
     float rule(vec2 q,vec2 fw,float every){
       vec2 f=abs(fract(q/every+.5)-.5)*every;
       vec2 inside=1.-smoothstep(vec2(.03),vec2(.75),f/fw);
       return max(inside.x,inside.y);
     }
     void main(){
       vec2 q=vUv*vec2(columns,rows);
       vec2 fw=max(fwidth(q),vec2(.0001));
       float thin=rule(q,fw,1.)*(1.-smoothstep(.27,.62,max(fw.x,fw.y)));
       float thick=rule(q,fw,8.);
       float crosshair=1.-smoothstep(.26,1.32,abs(q.x-channel-.5)/fw.x);
       float selected=1.-smoothstep(.26,1.22,abs(q.y-slot-.5)/fw.y);
       float pattern=.025*mod(floor(q.y/8.),2.)+.019*mod(floor(q.x/8.),2.);
       vec3 base=vec3(.009,.016,.023)+accent*(.105+pattern+.068*thin+.21*thick);
       base=mix(base,accent,.74*crosshair);
       base=mix(base,accent*1.08,selected);
       gl_FragColor=vec4(base,1.);
       #include <colorspace_fragment>
     }`,
    })
    const surface = mesh(plate, new T.PlaneGeometry(0.557, 0.717), mat)
    surface.userData.channels = p.kg.part.width
    surface.rotation.x = -Math.PI / 2
    surface.position.set(0, 0.012, 0)
    engraving(plate, kind + '   L' + t.layer + ' / H' + h, [0, 0.0128, 0.375], 0.39, 0.028, '#fffbef', 'top')
  }
  return { plate, tab }
}

function segment(parent: T.Group, p: FollowPlan, kind: 'K' | 'V') {
  const side = kind === 'K' ? -1 : 1
  const g = group(parent, 4)
  const heads = Array.from({ length: p.kg.heads }, (_, i) => headSheet(g, kind, i, p))
  const head = heads[p.target.head].plate
  // The selected slot runs along x, with row zero at the front.
  const point = vec(
    0.557 * ((p.target.dim + 0.5) / p.kg.part.width - 0.5),
    0.013,
    0.717 * (0.5 - (p.k.slot + 0.5) / p.kg.s.block),
  )
  const row = group(head, 5)
  row.position.copy(point)
  box(row, ink(kind === 'K' ? copper : jade), [-point.x, 0.001, 0], [0.557, 0.003, 0.0053])
  const bead = box(row, ink('#fffbea'), [0, 0.004, 0], [0.011, 0.006, 0.012])
  return {
    head,
    bead,
    row,
    update(u: number) {
      const part = ramp(u, 3.14, 4.68),
        fan = ramp(u, 4.02, 5.04)
      g.position.set(side * (0.31 + 0.5 * part), part * 0.1, part * 1.17 + 0.72 * fan)
      g.scale.set(1 + 1.4 * part, 1, 0.99 + 0.45 * part)
      g.rotation.set(0.11 * part + 0.36 * fan, -side * 0.075 * part, 0, 'YXZ')
      const step = 0.02 + (0.77 / heads.length) * fan
      for (const [h, { plate: sheet, tab }] of heads.entries()) {
        tab.visible = fan > 0.018
        tab.scale.x = Math.max(0.01, fan)
        // The selected head stays on top even for non-terminal local head IDs.
        const tier = h === p.target.head ? 0 : heads.length - h - Number(h < p.target.head)
        sheet.position.y = -(tier * step)
        sheet.position.z = tier * fan * 0.04
        sheet.scale.y = mix(0.74, 1.65, fan)
        sheet.visible = tier === 0 || u > 3.18
      }
    },
  }
}

// Etched component labels on the two top faces make the K/V split
// identifiable even from above. The live row itself is drawn by headSheet.
function lid(parent: T.Object3D, x: number, name: string, color: string) {
  const top = group(parent)
  top.position.x = x
  const grid = instanced(top, alloy(color, 0.44, 0.32), 29)
  for (let i = 0; i < 17; i++) instance(grid, i, 0, 0.001, (i - 8) * 0.045, 0.534, 0.001, 0.0028)
  for (let i = 0; i < 12; i++) instance(grid, i + 17, (i - 5.5) * 0.048, 0.001, 0, 0.0028, 0.001, 0.715)
  box(top, alloy('#17232b'), [0, 0.002, 0], [0.3, 0.002, 0.259], 0.002)
  engraving(top, name, [0, 0.007, 0], 0.212, 0.226, color, 'top')
  return top
}

function layeredBlock(root: T.Group, p: FollowPlan) {
  const block = group(root, 2)
  const { layersPerStage: n } = p.trace.plan
  const sheet = p.k.row
  const body = instanced(block, alloy('#293c4a', 0.52, 0.49), (n - 1) * 2)
  const rim = instanced(block, ink('#c3d1d4'), (n - 1) * 2)
  for (let layer = 0; layer < n - 1; layer++) {
    rim.setColorAt(layer * 2, new T.Color(layer % 4 === 0 ? '#c98e65' : '#827467'))
    rim.setColorAt(layer * 2 + 1, new T.Color(layer % 4 === 0 ? '#7bafb8' : '#577784'))
  }
  const kLid = lid(block, -0.31, 'K', copper)
  const vLid = lid(block, 0.31, 'V', jade)
  const point = vec(0, 0, 0)
  const direction = vec(0, 0, 0)
  const selected = group(block)
  const k = segment(selected, p, 'K')
  const v = segment(selected, p, 'V')
  // All sheets belong to ONE timed task. Fan them out only in transit,
  // without inferring separate per-layer delivery times from the byte count.
  function update(u: number, path: T.Curve<T.Vector3>, fraction: number) {
    const spread = ramp(u, 3, 4.08)
    const extend = ramp(u, 3.5, 5)
    const wave = Math.sin(Math.PI * fraction) ** 2
    const mid = (n - 1) / 2
    const lift = ramp(wave, 0, 0.48)
    const tilt = 0.13 * wave
    let id = 0
    for (let i = 0; i < n; i++) {
      if (i === sheet) continue
      const d = sheet - i
      const phase = fraction + (0.303 * wave * (mid - i)) / Math.max(1, mid)
      if (fraction < 1) path.getPointAt(phase, point).sub(block.position)
      else point.set(0, 0, 0)
      path.getTangentAt(phase, direction)
      const openGap = 0.264 + (0.547 * Math.abs(d)) / Math.max(1, d > 0 ? sheet : n - 1 - sheet)
      const y =
        point.y +
        mix((mid - i) * 0.021 + Math.sign(d) * 0.007, Math.sign(d) * openGap, spread) -
        lift * (mid - i) * 0.018
      const shift = point.z - 0.16 * lift - Math.abs(d) * spread * 0.018
      const spin = Math.atan2(-direction.y, -direction.x) * lift
      for (const side of [-1, 1]) {
        const w = 0.584 * (1 - 0.947 * lift)
        const local = side * (w * 0.526 + spread * 0.017)
        const x = point.x + local * Math.cos(spin)
        const height = y + local * Math.sin(spin)
        const depth = 0.785 - 0.22 * wave
        instance(body, id, x, height, shift, w, 0.015 + 0.023 * wave, depth, 0, spin)
        instance(
          rim,
          id,
          x,
          height,
          shift + depth / 2 + 0.001,
          w * 0.967,
          0.005 + 0.024 * wave,
          0.003,
          0,
          spin,
        )
        id++
      }
    }
    body.instanceMatrix.needsUpdate = rim.instanceMatrix.needsUpdate = true
    for (const cap of [kLid, vLid]) {
      cap.visible = sheet !== 0 && wave < 0.08
      cap.position.y = mix(mid * 0.021 + 0.016, 0.82, spread)
      cap.position.z = -sheet * spread * 0.018
      cap.scale.setScalar(1 - ramp(wave, 0, 0.08))
    }
    selected.position.set(0, (mid - sheet) * 0.021 * (1 - spread) - extend * 0.03 + 0.29 * lift, 0.72 * lift)
    selected.rotation.set(0.22 * wave, tilt, 0.052 * wave)
    selected.scale.setScalar(1 + 0.075 * wave)
    k.update(u)
    v.update(u)
  }
  return { block, selected, k, v, update }
}

function addressTray(root: T.Group, pos: V3, name: string, stop: number) {
  const base = group(root, stop)
  base.position.set(...pos)
  const steel = alloy('#8595a0', 0.31, 0.66)
  box(base, alloy('#243036'), [0, 0, 0], [1.36, 0.138, 0.949], 0.038)
  box(base, steel, [0, 0.066, 0], [1.33, 0.021, 0.936], 0.009)
  box(base, alloy('#15232b'), [0, 0.083, 0], [1.226, 0.018, 0.839], 0.006)
  engraving(base, name, [0, -0.001, 0.477], 0.78, 0.117, '#dde6e6')
  const pads = instanced(base, alloy('#cb9958'), 36)
  for (let i = 0; i < 36; i++) instance(pads, i, (i - 17.5) * 0.033, 0.096, 0.399, 0.02, 0.008, 0.058)
  for (const x of [-0.648, 0.648])
    for (const z of [-0.431, 0.431]) {
      box(base, steel, [x, 0.125, z], [0.034, 0.176, 0.035], 0.005)
    }
  return base
}
function stationaryBlock(root: T.Group, stop: number, n: number) {
  const stack = group(root, stop)
  const layers = instanced(stack, alloy('#293943', 0.48, 0.43), n)
  const traces = instanced(stack, ink('#66808c'), n)
  const top = group(stack)
  top.position.y = n * 0.021
  const face = instanced(top, alloy('#68828e', 0.5, 0.41), 24)
  for (let k = 0; k < 24; k++) instance(face, k, (k - 11.5) * 0.046, 0.003, 0, 0.025, 0.004, 0.71)
  for (let i = 0; i < n; i++) {
    instance(layers, i, 0, 0.012 + i * 0.021, 0, 1.184, 0.016, 0.785)
    instance(traces, i, 0, 0.016 + i * 0.021, 0.393, 1.159, 0.004, 0.002)
  }
  return stack
}

function bus(root: T.Group, path: T.Curve<T.Vector3>, stop: number) {
  const bundle = group(root, stop)
  const track = ink('#ce995f')
  track.transparent = true
  const filaments = ink('#eebd85')
  filaments.transparent = true
  for (const offset of [-0.13, -0.08, 0.08, 0.13]) {
    const lane = tube(bundle, path, track, 0.004)
    lane.position.z += offset
  }
  tube(bundle, path, filaments, 0.007)
  const pulses = instanced(bundle, ink('#ffda99'), 17)
  const pt = vec(0, 0, 0)
  return (fraction: number) => {
    bundle.visible = fraction < 1
    track.opacity = 0.58 * (1 - ramp(fraction, 0.8, 1))
    filaments.opacity = 0.8 * (1 - ramp(fraction, 0.8, 1))
    pulses.visible = fraction > 0 && fraction < 1
    if (!pulses.visible) return
    for (let i = 0; i < 17; i++) {
      const t = (fraction + i / 17) % 1
      path.getPointAt(t, pt)
      const y = Math.sin(Math.PI * t)
      instance(pulses, i, pt.x, pt.y, pt.z, 0.013, 0.013, 0.141 * y)
    }
    pulses.instanceMatrix.needsUpdate = true
  }
}

/** Anchor the explanatory page index to the selected device's HBM,
 * without equating a software page with an individual HBM die. */
export function memory(root: T.Group, p: FollowPlan, hardware: Equipment) {
  const { trace: r, target: t } = p
  const unit = hardware.station(p.wait.state.engine, t.rank)
  root.position.copy(hardware.anchor(unit, 'HBMAnchor', t.rank))
  const local = (name: string, raise: number) => {
    const pos = hardware.anchor(unit, name, t.rank).sub(root.position)
    pos.y += raise
    return pos
  }
  const clearance = 0.106 + r.plan.layersPerStage * 0.0105
  const ram = local('Host', clearance + 0.26)
  const disk = local('SSD', clearance + 0.21)
  const page = vec(0, 0.53 + clearance, 0)
  const h2d = new T.CubicBezierCurve3(
    ram,
    ram.clone().add(vec(-0.45, 1.25, 0.45)),
    page.clone().add(vec(0.49, 1.56, 0.45)),
    page,
  )
  const read = p.read
    ? new T.CubicBezierCurve3(
        disk,
        disk.clone().add(vec(-0.5, 1.2, 0)),
        ram.clone().add(vec(0.51, 1.27, 0)),
        ram,
      )
    : null
  const drawCopy = bus(root, h2d, 1)
  const drawRead = read ? bus(root, read, -1) : null
  const host = addressTray(root, [ram.x, ram.y - clearance, ram.z], p.block + ' / DRAM', 0)
  const retained = stationaryBlock(host, 0, r.plan.layersPerStage)
  retained.position.y = 0.099
  const station = addressTray(root, [0, page.y - clearance, 0], p.page + ' / HBM', 2)
  const anchors = instanced(root, alloy('#566978', 0.3, 0.59), 8)
  for (let i = 0; i < 8; i++)
    instance(anchors, i, ((i % 4) - 1.5) * 0.091, 0.236, Math.floor(i / 4) * 0.146 - 0.071, 0.05, 0.48, 0.039)
  const indicator = box(station, ink(copper), [0, -0.069, 0.475], [1.17, 0.013, 0.014])
  const traveller = layeredBlock(root, p)
  // Connect both selected rows to the queries that use this page before
  // the featured row. The endpoints move with the two separated heads.
  const readout = group(root, 4)
  const reader = mesh(readout, new T.OctahedronGeometry(0.04), ink('#f1c986'))
  const wires = [traveller.k, traveller.v].map((segment, i) => ({
    segment,
    line: box(readout, ink(i ? jade : copper), [0, 0, 0], [0.005, 0.005, 1]),
    point: new T.Vector3(),
  }))
  const neighbors = p.neighbors.map((pg, i) => {
    const site = addressTray(root, [i === 0 ? -1.29 : 0.57, 0.315, -1.26], `B${pg.block} / P${pg.id}`, 3)
    const stack = stationaryBlock(site, 3, r.plan.layersPerStage)
    stack.position.y = 0.097
    const op = p.transfers.find((tk) => tk.kind === 'h2d' && tk.block === pg.block)
    return { site, stack, op }
  })
  return {
    ram,
    disk,
    page,
    station,
    host,
    neighbors,
    reader,
    ...traveller,
    update(frame: FollowFrame) {
      const { u, load } = frame
      const point = traveller.block.position
      if (read && u < 0) read.getPointAt(frame.read, point)
      else h2d.getPointAt(load, point)
      point.y += ramp(u, 3, 4.08) * 0.52
      drawCopy(load)
      drawRead?.(frame.read)
      retained.visible = load > 0.008
      retained.scale.y = ramp(load, 0.008, 0.125)
      for (const n of neighbors) {
        const fraction = n.op ? progress(n.op, frame.time) : 1
        n.stack.visible = fraction > 0.001
        n.stack.scale.y = Math.max(0.001, fraction)
      }
      indicator.material.color.set(
        frame.status === 'invalid' ? '#ff5756' : frame.acknowledged ? jade : copper,
      )
      indicator.scale.x = Math.max(0.006, load)
      indicator.position.x = (load - 1) * 0.585
      traveller.update(u, read && u < 0 ? read : h2d, u < 0 ? frame.read : load)
      readout.visible = !!frame.reading && frame.event.id !== p.consumer?.id && u >= 3.51 && u < 5
      if (readout.visible) {
        for (const { point, segment } of wires) root.worldToLocal(segment.bead.getWorldPosition(point))
        reader.position.lerpVectors(wires[0].point, wires[1].point, 0.5)
        reader.position.y += 0.55
        for (const { point, line } of wires) {
          line.position.lerpVectors(point, reader.position, 0.5)
          line.scale.z = point.distanceTo(reader.position)
          line.lookAt(reader.getWorldPosition(point))
        }
      }
    },
  }
}
