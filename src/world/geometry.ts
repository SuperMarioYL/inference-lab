import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
export const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
export type Hit = { action: string; hint: string }
export const amber = '#f39022'
export const cyan = '#40acb2'
export const blue = '#2e5283'
export const ice = '#a1c4d9'
export const ink = '#253f59'
export const steel = '#668296'

export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}

// Matrix microstructure lives on each face and vanishes below a pixel.
// Heights, coordinates and highlighted cells come from the simulator.
// A procedural etch avoids allocating a texture per layer or activating
// one mesh per number in a large model.
function tiles() {
  return new T.ShaderMaterial({
    uniforms: { paper: { value: new T.Color(0xffffff) }, veil: { value: 0 } },
    vertexShader: `
      varying vec3 shade;
      varying vec3 norm;
      varying vec3 local;
      varying vec2 tex;
      varying vec2 density;
      varying float seed;
      void main(){
        mat4 model = modelMatrix*instanceMatrix;
        vec3 span=vec3(length(model[0].xyz),length(model[1].xyz),length(model[2].xyz));
        vec3 n = normalize(mat3(model)*(normal/(span*span)));
        norm=n;
        shade=instanceColor;
        tex=uv;
        local=position;
        vec3 a=abs(normal);
        density = clamp((a.y>.6 ? span.xz : a.x>.6 ? span.zy : span.xy)*vec2(16.,19.),vec2(2.),vec2(78.));
        seed=float(gl_InstanceID);
        gl_Position=projectionMatrix*viewMatrix*model*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 shade;
      varying vec3 norm;
      varying vec3 local;
      varying vec2 tex;
      varying vec2 density;
      varying float seed;
      uniform vec3 paper;
      uniform float veil;
      float hash(vec2 p){
        vec3 v=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)+seed*.015);
        v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      void main(){
        vec2 cell=tex*floor(density+.5);
        vec2 dist=abs(fract(cell-.5)-.5);
        vec2 d=fwidth(cell);
        float fade=1.-smoothstep(.26,1.0,max(d.x,d.y));
        float line=1.-smoothstep(.018,.125,min(dist.x,dist.y));
        float grain=hash(floor(cell));
        float k=mix(.91,.86+grain*.26+step(.935,grain)*.11-line*.26,fade);
        vec3 N=normalize(norm);
        float l=.74+.56*dot(N,normalize(vec3(-.42,1.,.19)));
        float edgeLight=smoothstep(.28,.58,local.y+local.z*.25);
        float chamfer = 1.-max(abs(N.x),max(abs(N.y),abs(N.z)));
        vec3 p=abs(local);
        float rim=smoothstep(.463,.499,max(min(p.x,p.z),max(min(p.y,p.z),min(p.x,p.y))));
        vec3 tone=shade*(l+.18*edgeLight)*k + vec3(.08,.12,.14)*(.68+grain*.07)*max(0.,N.y)
                 + (rim*.28+chamfer)*vec3(.13,.24,.31);
        tone=mix(tone,paper,veil);
        gl_FragColor=vec4(tone,1.);
        #include <colorspace_fragment>
      }`,
  })
}

export type Batch = ReturnType<typeof batch>
/** A dense layer owns a small set of instanced batches and their pick IDs. */
export function batch(parent: T.Group, count: number, style: 'tile' | 'satin' | 'plain' | 'dot' = 'satin') {
  const shape =
    style === 'dot'
      ? new T.SphereGeometry(0.5, 12, 8)
      : style === 'plain'
        ? new T.BoxGeometry(1, 1, 1)
        : new RoundedBoxGeometry(1, 1, 1, 1, style === 'tile' ? 0.025 : 0.066)
  const material =
    style === 'tile'
      ? tiles()
      : style === 'dot'
        ? new T.MeshBasicMaterial()
        : new T.MeshStandardMaterial({ roughness: 0.31, metalness: style === 'plain' ? 0.28 : 0.5 })
  const mesh = new T.InstancedMesh(shape, material, count)
  // Even the initially empty traffic batch needs its shader attribute.
  mesh.setColorAt(0, new T.Color(0xffffff))
  mesh.count = 0
  mesh.frustumCulled = false
  const actions: Hit[] = []
  mesh.userData.picks = actions
  parent.add(mesh)
  const transform = new T.Object3D(),
    tint = new T.Color()
  function add(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    action = '',
    hint = '',
    angle = 0,
    pitch = 0,
  ) {
    const i = mesh.count++
    if (i >= count) throw Error('Exceeded instance budget ' + count)
    transform.position.set(x, y, z)
    transform.scale.set(w, h, d)
    transform.rotation.set(pitch, angle, 0)
    transform.updateMatrix()
    mesh.setMatrixAt(i, transform.matrix)
    mesh.setColorAt(i, tint.set(color))
    actions[i] = { action, hint }
    return i
  }
  function commit() {
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.boundingSphere = null
  }
  function clear() {
    mesh.count = 0
    actions.length = 0
  }
  return { mesh, add, commit, clear }
}

export function link(parent: T.Group, points: T.Vector3[], color: string, width = 0.012, dotted = false) {
  const curve = new T.CatmullRomCurve3(points)
  if (dotted) {
    const stroke = new T.Line(
      new T.BufferGeometry().setFromPoints(curve.getPoints(50)),
      new T.LineDashedMaterial({ color, transparent: true, opacity: 0.85, dashSize: 0.079, gapSize: 0.073 }),
    )
    stroke.computeLineDistances()
    parent.add(stroke)
    return stroke
  }
  const line = new T.Mesh(new T.TubeGeometry(curve, 42, width, 5, false), new T.MeshBasicMaterial({ color }))
  parent.add(line)
  return line
}

/** Screen-readable print on the 3D object, not an overlay with a fixed position. */
export function engrave(
  parent: T.Group,
  text: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  fg: string,
  angle = 0,
) {
  const canvas = document.createElement('canvas')
  canvas.height = 80
  canvas.width = Math.max(32, Math.round((80 * w) / h))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = fg
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '600 55px "SF Mono", "Menlo", monospace'
  ctx.fillText(text, canvas.width / 2, 40, canvas.width * 0.96)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  const label = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      toneMapped: false,
    }),
  )
  label.position.set(x, y, z)
  label.rotation.x = angle
  parent.add(label)
  return label
}

export function atmosphere(root: T.Object3D, light: boolean) {
  const paper = new T.Color(light ? '#f3f6fb' : '#121923')
  const veil = { value: 0 }
  const tint = paper.clone().convertLinearToSRGB()
  root.traverse((obj) => {
    if (!(obj instanceof T.Mesh || obj instanceof T.Line)) return
    const mat = obj.material
    if (mat.isShaderMaterial && mat.uniforms.veil) {
      mat.uniforms.paper.value = paper
      mat.uniforms.veil = veil
    } else {
      mat.needsUpdate = true
      mat.onBeforeCompile = (shader: T.WebGLProgramParametersWithUniforms) => {
        shader.uniforms.veil = veil
        shader.uniforms.paper = { value: tint }
        shader.fragmentShader =
          'uniform float veil;uniform vec3 paper;\n' +
          shader.fragmentShader.replace(
            '#include <colorspace_fragment>',
            '#include <colorspace_fragment>\n gl_FragColor.rgb=mix(gl_FragColor.rgb,paper,veil);',
          )
      }
    }
  })
  return veil
}
export function dispose(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line) {
      if (o instanceof T.InstancedMesh) o.dispose()
      o.geometry.dispose()
      o.material.map?.dispose()
      o.material.dispose()
    }
  })
}
