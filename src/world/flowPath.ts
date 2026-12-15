import * as T from 'three'
import type { Beat } from '../guide/flow'
import { group, v } from './geometry'
import type { Space } from './spatial'

// The centreline lives in world space. Widen it in the vertex shader so a
// cross-layer route stays as legible at overview distance as in a close-up.
export function flowPath(light: boolean) {
  const root = new T.Group()
  const curve = new T.CubicBezierCurve3()
  const tone = new T.Color()
  const size = new T.Vector2()
  const uniforms = {
    a: { value: curve.v0 },
    b: { value: curve.v1 },
    c: { value: curve.v2 },
    d: { value: curve.v3 },
    viewport: { value: size },
    tone: { value: tone },
    phase: { value: 0 },
    dashes: { value: 0 },
    edge: { value: new T.Color(light ? '#ffffff' : '#10182b') },
  }
  const ribbon = new T.Mesh(
    new T.PlaneGeometry(1, 2, 56, 1),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: `
      uniform vec3 a,b,c,d;
      uniform vec2 viewport;
      varying vec2 coord;
      vec4 projectPoint(float t) {
        float u=1.-t;
        vec3 p=u*u*u*a + 3.*u*u*t*b + 3.*u*t*t*c + t*t*t*d;
        return projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }
      void main() {
        float t=uv.x;
        vec4 here=projectPoint(t);
        vec4 next=projectPoint(t+.002);
        vec2 tangent = (next.xy/next.w-here.xy/here.w)*viewport;
        vec2 side = vec2(-tangent.y,tangent.x)/max(length(tangent),.00001);
        here.xy += side * position.y * 9. / viewport * here.w;
        coord=vec2(t,position.y);
        gl_Position=here;
      }`,
      fragmentShader: `
      uniform vec3 tone,edge;
      uniform float phase,dashes;
      varying vec2 coord;
      void main(){
        float x=coord.x;
        float r=abs(coord.y);
        float core=1.-smoothstep(.29,.44,r);
        float pulse=smoothstep(phase-.22,phase,x)*(1.-smoothstep(phase,phase+.02,x));
        float ink=mix(.40,.98,1.-smoothstep(phase-.02,phase+.02,x));
        float dash=dashes>0. ? 1.-smoothstep(.56,.65,fract(x*dashes)) : 1.;
        vec3 stripe=mix(tone,vec3(1.),.27*pulse);
        gl_FragColor=vec4(mix(edge,stripe,core),dash*ink*mix(.57,1.,core)*(1.-smoothstep(.58,.88,r)));
        #include <colorspace_fragment>
      }`,
    }),
  )
  ribbon.frustumCulled = false
  ribbon.renderOrder = 40
  root.add(ribbon)
  const paint = (color: T.ColorRepresentation) =>
    new T.MeshBasicMaterial({
      color,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  function focus() {
    const base = group(root)
    const rim = new T.Mesh(new T.RingGeometry(0.68, 1, 48), paint('#fff'))
    const ring = new T.Mesh(new T.RingGeometry(0.74, 0.94, 48), paint('#fff'))
    const halo = new T.Mesh(new T.CircleGeometry(1, 48), paint('#fff'))
    const lamp = new T.PointLight(0xffffff, 0, 2.1, 2)
    lamp.position.y = 0.62
    base.add(rim, ring, halo, lamp)
    halo.renderOrder = 41
    rim.renderOrder = 42
    ring.renderOrder = 43
    return { base, ring, halo, lamp }
  }
  const source = focus(),
    middle = focus(),
    destination = focus()
  const arrow = new T.Mesh(new T.ConeGeometry(1, 2.15, 12), paint('#fff'))
  const marker = new T.Mesh(new T.SphereGeometry(1, 20, 12), paint('#fff'))
  const dot = new T.Mesh(new T.SphereGeometry(0.48, 20, 12), paint('#fff'))
  arrow.renderOrder = 44
  marker.renderOrder = 45
  dot.renderOrder = 46
  marker.add(dot)
  root.add(marker, arrow)
  const direction = v(),
    up = v(0, 1, 0),
    tmp = v()
  function update(
    world: Space,
    beat: Beat,
    fraction: number,
    camera: T.PerspectiveCamera,
    viewport: { width: number; height: number },
    packet: HTMLSpanElement | null,
  ) {
    const from = world.anchors[beat.from],
      to = world.anchors[beat.to]
    const control = beat.kind === 'control'
    const actual = beat.kind === 'copy'
    tone.set(control ? (light ? '#155cda' : '#61aeff') : light ? '#ef6a0a' : '#ffae35')
    size.set(viewport.width, viewport.height)
    const via = beat.via && world.anchors[beat.via]
    if (actual) curve.copy(world.transport)
    else {
      curve.v0.copy(from)
      curve.v3.copy(to)
      curve.v1.lerpVectors(from, to, 0.28)
      curve.v2.lerpVectors(from, to, 0.72)
      const span = from.distanceTo(to)
      if (via) {
        // P(1/2) must be the live page, not an arbitrary point on the arch.
        tmp
          .lerpVectors(from, to, 0.5)
          .sub(via)
          .multiplyScalar(4 / 3)
        curve.v1.sub(tmp)
        curve.v2.sub(tmp)
      } else if (Math.abs(from.y - to.y) > span * 0.6) {
        const offset = Math.min(1.65, span * 0.26) * (from.x < 0 ? -1 : 1)
        curve.v1.x += offset
        curve.v2.x += offset
      } else {
        const lift = Math.min(span * 0.34, 1.38)
        curve.v1.y += lift
        curve.v2.y += lift
      }
    }
    const pixel = (p: T.Vector3) =>
      (Math.max(0.01, -tmp.copy(p).applyMatrix4(camera.matrixWorldInverse).z) *
        2 *
        Math.tan(T.MathUtils.degToRad(camera.fov * 0.5))) /
      size.y
    const travel = actual ? fraction : T.MathUtils.smoothstep(fraction, 0.07, 0.83)
    uniforms.phase.value = travel
    uniforms.dashes.value = control ? T.MathUtils.clamp(from.distanceTo(to) / pixel(from) / 13, 5, 36) : 0
    function illuminate(node: ReturnType<typeof focus>, at: T.Vector3, strength: number) {
      const scale = pixel(at) * (12 + 5 * strength)
      node.base.position.copy(at)
      node.base.quaternion.copy(camera.quaternion)
      node.base.scale.setScalar(scale)
      node.ring.material.color.copy(tone)
      node.halo.material.color.copy(tone)
      node.halo.material.opacity = 0.12 + 0.13 * strength
      node.halo.scale.setScalar(1.4)
      node.lamp.color.copy(tone)
      node.lamp.intensity = 1 + strength * 4
      node.lamp.position.y = 0.55 / scale
    }
    middle.base.visible = !!via
    if (via) illuminate(middle, via, 1 - Math.abs(2 * travel - 1))
    illuminate(source, from, 1 - travel)
    illuminate(destination, to, travel)
    marker.visible = !actual && travel > 0 && travel < 1
    curve.getPoint(travel, marker.position)
    if (packet) {
      const point = tmp.copy(marker.position).project(camera)
      const x = (1 + point.x) * size.x * 0.5,
        y = (1 - point.y) * size.y * 0.5
      const w = packet.offsetWidth
      const left = x > size.x * 0.68 ? x - w - 16 : x + 16
      // Keep the tag close to its moving point, clear of the endpoints.
      packet.style.visibility =
        travel > 0.04 &&
        travel < 0.96 &&
        left >= 0 &&
        left + w <= size.x &&
        point.z < 1 &&
        y > 0 &&
        y < size.y
          ? 'visible'
          : 'hidden'
      packet.style.transform = `translate3d(${left}px,${y > 53 ? y - 36 : y + 14}px,0)`
    }
    marker.scale.setScalar(pixel(marker.position) * 6.5)
    marker.material.color.copy(tone)
    const tip = travel === 1 ? 0.8 : Math.min(0.82, Math.max(0.19, travel + 0.06))
    curve.getPoint(tip, arrow.position)
    curve.getTangent(tip, direction)
    arrow.quaternion.setFromUnitVectors(up, direction)
    arrow.scale.setScalar(pixel(arrow.position) * 5.7)
    arrow.material.color.copy(tone)
  }
  return { root, update }
}
