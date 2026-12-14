import * as T from 'three'
import type { FollowFrame, FollowPlan } from '../flow/follow'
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
import type { memory } from './followMemory'

type Memory = ReturnType<typeof memory>
const tau = Math.PI * 2

/** All 128 channels, including the sign of Q, move between the row readout
 * and the product. The backing sheet remains bound to its original page. */
function channelStrip(
  root: T.Group,
  values: number[],
  channel: number,
  color: string,
  name: string,
  stop: number,
) {
  const object = group(root, stop)
  const pitch = 2.8 / values.length
  const rail = alloy('#42505a', 0.34, 0.62)
  box(object, rail, [0, -0.017, 0], [2.91, 0.035, 0.146], 0.012)
  box(object, ink(color), [0, 0, 0.071], [2.884, 0.004, 0.009])
  const finish = alloy(color, 0.32, 0.32)
  const bars = instanced(object, finish, values.length)
  bars.userData.channels = values.length
  bars.userData.series = { name, values }
  const signal = box(object, ink('#fff4bf'), [0, 0.15, 0], [pitch * 1.04, 0.3, 0.13])
  const mark = group(object)
  const center = (channel + 0.5 - values.length / 2) * pitch
  const id = engraving(object, name, [-1.67, 0, 0], 0.38, 0.125, color)
  id.rotation.x = -0.5
  for (let i = 0; i < values.length; i++) {
    const level = values[i] * 0.207
    instance(
      bars,
      i,
      (i + 0.5 - values.length / 2) * pitch,
      level * 0.5,
      0,
      pitch * 0.76,
      Math.max(0.001, Math.abs(level)),
      0.096,
    )
    bars.setColorAt(i, new T.Color('#ffffff').multiplyScalar(i % 8 === 0 ? 1.5 : values[i] < 0 ? 0.55 : 1))
  }
  const h = values[channel] * 0.207
  signal.scale.y = Math.max(0.001, Math.abs(h) / 0.3)
  signal.position.set(center, h / 2, 0)
  mark.position.set(center, h, 0.066)
  return { object, mark, id, finish }
}

function hoop(parent: T.Object3D, radius: number, y: number, width: number, mat: T.Material) {
  const hoop = mesh(parent, new T.TorusGeometry(radius, width, 6, 160), mat)
  hoop.position.y = y
  hoop.rotation.x = Math.PI / 2
  return hoop
}
/** Index order around the arc is token order, and the bar height is α/max(α).
 * Every term of the actual sampled row enters the denominator. */
function attentionArc(parent: T.Group, p: FollowPlan) {
  const { row: r, target: t } = p
  const ring = group(parent, 7)
  const n = t.query + 1
  const radius = 1.73
  const span = tau * 0.836
  const angle = (i: number) => ((i + 0.5) / n - 0.5) * span
  const peak = Math.max(...r!.weights)
  const bars = instanced(ring, alloy('#7296af', 0.42, 0.48), n)
  bars.userData.weight = true
  const ticks = instanced(ring, ink('#c3cdd0'), Math.ceil(n / 8))
  const ang = angle(t.token)
  const top = vec(Math.sin(ang) * radius, 0, -Math.cos(ang) * radius)
  const accent = group(ring)
  accent.position.copy(top)
  accent.rotation.y = -ang
  const ht = (i: number) => 0.012 + (r!.weights[i] / peak) * 0.64
  const marker = group(accent)
  marker.position.y = ht(t.token)
  const arc = mesh(
    ring,
    new T.RingGeometry(1.51, 1.84, 196, 1, (Math.PI - span) / 2, span),
    alloy('#424f56', 0.31, 0.57),
  )
  arc.rotation.x = -Math.PI / 2
  const width = Math.min(0.105, ((span * radius) / n) * 0.68)
  for (let i = 0; i < n; i++) {
    const a = angle(i),
      h = ht(i),
      x = Math.sin(a),
      z = -Math.cos(a)
    instance(bars, i, radius * x, h * 0.5, radius * z, width, h, 0.095, -a)
    bars.setColorAt(i, new T.Color('#ffffff').multiplyScalar(i % 16 === 0 ? 1.42 : i % 4 === 0 ? 1 : 0.73))
    if (i % 8 === 0)
      instance(
        ticks,
        Math.floor(i / 8),
        1.584 * x,
        0.005,
        1.584 * z,
        0.008,
        0.008,
        i % 32 === 0 ? 0.132 : 0.075,
        -a,
      )
  }
  // A cursor straddles the true column. Its width is not a measure of α.
  box(accent, ink(copper), [0, ht(t.token) * 0.5, 0], [Math.max(width, 0.016), ht(t.token), 0.152])
  box(accent, ink(copper), [0, 0.008, 0.131], [0.025, 0.013, 0.217])
  // Preserve the prompt's block boundaries as an inner scale so the
  // selected position can be located in the context of its original page.
  const block = p.trace.scenario.block
  for (let start = 0; start < n; start += block) {
    const from = angle(start - 0.5),
      to = angle(Math.min(n, start + block) - 0.5)
    const middle = (from + to) / 2
    const chosen = t.token >= start && t.token < start + block
    const strip = mesh(
      ring,
      new T.RingGeometry(1.304, 1.49, Math.ceil(34 * (to - from)), 1, Math.PI / 2 - to, (to - from) * 0.989),
      alloy(chosen ? '#b55e2a' : (start / block) % 2 ? '#28343b' : '#435766', 0.5, 0.34),
    )
    strip.rotation.x = -Math.PI / 2
    strip.position.y = 0.006
    if (to - from < 0.235) continue
    const tag = engraving(
      ring,
      'B' + start / block,
      [Math.sin(middle) * 1.396, 0.008, -Math.cos(middle) * 1.396],
      0.194,
      0.125,
      '#ffffff',
      'top',
    )
    tag.rotation.order = 'YXZ'
    tag.rotation.y = -middle + (Math.abs(middle) > Math.PI / 2 ? Math.PI : 0)
  }
  const base = alloy('#727d85', 0.38, 0.7)
  hoop(ring, 1.847, -0.012, 0.014, base)
  hoop(ring, 1.499, -0.015, 0.012, base)
  const disc = mesh(ring, new T.CylinderGeometry(1.828, 1.76, 0.067, 132), alloy('#202b32', 0.37, 0.62))
  disc.position.y = -0.052
  const bezel = mesh(ring, new T.CylinderGeometry(1.464, 1.48, 0.023, 132), alloy('#2a3943', 0.72, 0.34))
  bezel.position.y = -0.012
  const name = engraving(ring, p.q, [0, 0.019, -0.37], 0.841, 0.205, '#d9e5e9', 'top')
  const denom = engraving(ring, 'SOFTMAX', [0, 0.014, -0.104], 0.66, 0.125, '#95adbd', 'top')
  return { ring, marker, bars, name, denom, angle, n, top: top.clone().setY(ht(t.token)) }
}

export function computation(root: T.Group, p: FollowPlan, mem: Memory, height: number) {
  const r = p.row!
  const d = p.target.dim
  const work = group(root)
  const center = vec(-1.06, height, 3.52)
  work.position.copy(center)
  const k = channelStrip(work, r.kPrime, d, copper, p.key, 6)
  const v = channelStrip(work, p.values, d, jade, p.value, 5)
  const q = channelStrip(work, r.qPrime, d, '#e8e4cf', p.q, 6)
  const products = channelStrip(
    work,
    r.qPrime.map((x, i) => x * r.kPrime[i]),
    d,
    copper,
    'Q·K',
    6,
  )
  const arc = attentionArc(work, p)
  const qPos = vec(0, 1.0, -0.47),
    kPos = vec(0, 0.36, -0.13),
    vPos = vec(0, 0.04, 0.65)
  const reducePos = vec(0, 0.56, -0.29)
  const sum = group(work, 8)
  const hub = mesh(sum, new T.CylinderGeometry(0.435, 0.49, 0.12, 72), alloy('#9daab1', 0.25, 0.84))
  hub.position.y = 0.062
  const hubTop = mesh(sum, new T.CylinderGeometry(0.396, 0.406, 0.048, 72), alloy('#25333b', 0.3, 0.5))
  hubTop.position.y = 0.133
  hoop(sum, 0.406, 0.158, 0.012, ink(jade))
  engraving(sum, 'O[' + d + ']', [0, 0.159, 0], 0.545, 0.185, '#f6f5ee', 'top')
  const out = group(sum)
  out.position.set(0, 0.175, 0)
  const end = out.position.clone().add(vec(0, 0, -0.23))
  sum.position.z = -0.23
  const picked = v.mark.position.clone().add(vec(0, 0.04, 0.73))
  const path = new T.CubicBezierCurve3(
    arc.top,
    arc.top.clone().add(vec(0, 0.52, 0.1)),
    picked.clone().add(vec(-0.2, 0.28, 0.05)),
    picked,
  )
  const finish = new T.CubicBezierCurve3(
    picked,
    picked.clone().add(vec(0, 0.55, -0.08)),
    end.clone().add(vec(0, 0.57, 0.13)),
    end,
  )
  const first = tube(work, path, ink(copper), 0.008)
  const tail = tube(work, finish, ink(jade), 0.012)
  const bead = mesh(work, new T.SphereGeometry(0.046, 20, 12), ink('#fff0bd'))
  const next = group(work)
  // Each spoke carries one column's contribution to the output channel.
  const fan = instanced(next, ink('#647683'), arc.n)
  fan.material.transparent = true
  const peak = Math.max(...r.weights)
  for (let i = 0; i < arc.n; i++) {
    const a = arc.angle(i)
    const amount = r.contributions[i]
    const x = Math.sin(a) * 1.287,
      z = -Math.cos(a) * 1.287
    const length = Math.hypot(x, z - end.z) - 0.36
    const yaw = Math.atan2(x, z - end.z)
    const width = amount ? Math.min(0.007, 2.7 / arc.n) : 0.00001
    instance(
      fan,
      i,
      x - (Math.sin(yaw) * length) / 2,
      0.009,
      z - (Math.cos(yaw) * length) / 2,
      width,
      0.001,
      length,
      yaw,
    )
    fan.setColorAt(i, new T.Color(0xffffff).multiplyScalar(0.2 + (0.68 * r.weights[i]) / peak))
  }
  const links = instanced(work, ink('#778387'), r.width)
  const pairGuide = instanced(work, ink('#fff6c8'), 1)
  const joint = new T.Object3D()
  const start = vec(0, 0, 0),
    offset = vec(0, 0, 0)
  const yAxis = vec(0, 1, 0)
  function connectPairs() {
    for (let i = 0; i < r.width; i++) {
      const x = ((i + 0.5 - r.width / 2) * 2.8) / r.width
      start.set(x, r.qPrime[i] * 0.207, 0.052).applyMatrix4(q.object.matrix)
      offset
        .set(x, r.kPrime[i] * 0.207, 0.052)
        .applyMatrix4(k.object.matrix)
        .sub(start)
      joint.position.copy(start).addScaledVector(offset, 0.5)
      const width = i === d ? 0.009 : 0.0017
      joint.scale.set(width, offset.length(), width)
      joint.quaternion.setFromUnitVectors(yAxis, offset.normalize())
      joint.updateMatrix()
      links.setMatrixAt(i, joint.matrix)
      if (i === d) pairGuide.setMatrixAt(0, joint.matrix)
    }
    links.instanceMatrix.needsUpdate = pairGuide.instanceMatrix.needsUpdate = true
  }
  const from = vec(0, 0, 0)
  function extract(slice: Memory['k'], vector: ReturnType<typeof channelStrip>, to: T.Vector3, t: number) {
    from.set(0, 0.013, slice.row.position.z)
    slice.head.localToWorld(from)
    work.worldToLocal(from)
    vector.object.position.lerpVectors(from, to, t)
    vector.object.position.y += Math.sin(Math.PI * t) * 0.467
    vector.object.rotation.set((1 - t) * 0.47, (1 - t) * slice.head.parent!.rotation.y, 0, 'YXZ')
    vector.object.scale.set(mix(0.456, 1, t), Math.max(0.005, t), mix(0.069, 1, t))
    vector.id.visible = t > 0.56
  }
  return {
    work,
    center,
    k,
    v,
    q,
    products,
    arc,
    bead,
    out,
    update(f: FollowFrame, light: boolean) {
      const u = f.u
      work.visible = u > 5
      q.finish.color.set(light ? '#505e72' : '#e8e4cf')
      q.id.material.color.copy(q.finish.color)
      if (u < 4.89) return
      const spread = ramp(u, 5, 5.91),
        pair = ramp(u, 6.06, 6.36),
        release = ramp(u, 6.49, 6.98)
      const unfold = ramp(u, 6.31, 6.99)
      work.updateWorldMatrix(true, false)
      extract(mem.k, k, kPos, spread)
      extract(mem.v, v, vPos, spread)
      v.object.position.z += 0.08 * unfold
      q.object.position.copy(qPos)
      q.object.scale.set(1, Math.max(0.001, ramp(u, 5.33, 5.83)), 1)
      q.object.visible = u > 5.34 && pair < 0.999
      for (const lane of [q, k]) {
        lane.object.position.lerp(reducePos, pair)
        lane.object.scale.y *= 1 - 0.95 * pair
      }
      k.object.visible = pair < 0.999
      links.visible = pairGuide.visible = u > 5.83 && u < 6.345
      if (links.visible) {
        q.object.updateMatrix()
        k.object.updateMatrix()
        connectPairs()
      }
      products.object.visible = u > 6.32 && release < 1
      products.object.position.lerpVectors(reducePos, arc.top, release)
      products.object.position.y += Math.sin(release * Math.PI) * 0.38
      products.object.scale.set(
        1 - 0.985 * release,
        Math.max(0.001, ramp(u, 6.32, 6.47) * (1 - release)),
        1 - 0.61 * release,
      )
      products.id.visible = release < 0.2
      arc.ring.visible = unfold > 0.001
      arc.ring.position.y = -0.89 * (1 - unfold)
      arc.ring.scale.set(mix(0.35, 1, unfold), unfold, mix(0.35, 1, unfold))
      next.visible = u >= 7.51
      fan.material.opacity = ramp(u, 7.51, 8) * 0.72
      arc.name.visible = arc.denom.visible = u < 7.47
      const multiply = ramp(u, 7.0, 7.57),
        collect = ramp(u, 7.57, 8)
      sum.visible = u >= 7.36
      sum.scale.setScalar(Math.max(0.001, ramp(u, 7.36, 7.84)))
      first.visible = !!p.active && u > 7
      first.geometry.setDrawRange(0, Math.floor(multiply * 48) * 36)
      tail.visible = !!p.active && collect > 0
      tail.geometry.setDrawRange(0, Math.floor(collect * 48) * 36)
      bead.visible = !!p.active && u > 7
      if (u < 7.57) path.getPointAt(multiply, bead.position)
      else finish.getPointAt(collect, bead.position)
    },
  }
}
