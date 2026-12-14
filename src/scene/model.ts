import * as T from 'three'
import { surface, type Surface } from './surfaces'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export type V3 = [number, number, number]
type Tick = { x: number; y: number; width: number; height: number; text: string; color: string }
export type Note = {
  dock: 'nw' | 'ne' | 'sw' | 'se'
  /** Model-local point on the same primitive as the associated pick action. */
  point: V3
  /** Optional routing point in the model, for example a gutter between pages. */
  via?: V3
  title: string
  body: string
  action: string
  edge?: 'top' | 'bottom' | 'left' | 'right'
  tone?: 'selected' | 'flow'
  value?: string
  /** ID of the transfer whose progress is read from the current playhead. */
  task?: number
}
export type Mark = { point: V3; dx: number; dy: number; name: string; action: string; note?: string }
type Batch = {
  mesh?: T.InstancedMesh
  geo: T.BufferGeometry
  material: T.Material
  items: { position: V3; scale: V3; color: string; action: string }[]
}
type Finish = 'metal' | 'matte' | 'flat' | 'glass'
export const warm = '#ffb955',
  mint = '#65ebc5',
  blue = '#79baff'
export class Model {
  root = new T.Group()
  marks: Mark[] = []
  readonly ticks = new Map<number, Tick[]>()
  readonly hints = new Map<string, string>()
  /** SVG glyphs share a camera transform per depth. Keep a hit plane at
   * each printed label so orbiting and mesh picking still use one surface. */
  tick(action: string, point: V3, width: number, height: number, text: string, color: string) {
    const [x, y, z] = this.xyz(point)
    const labels = this.ticks.get(z) ?? []
    labels.push({ x, y, width, height, text, color })
    this.ticks.set(z, labels)
    if (!action) return
    const pick = new T.Mesh(
      new T.PlaneGeometry(width, height),
      new T.MeshBasicMaterial({ side: T.DoubleSide }),
    )
    pick.visible = false
    pick.position.set(x, y, z)
    this.attach(pick, action)
  }
  notes: Note[] = []
  note(info: Note) {
    this.notes.push({ ...info, point: this.xyz(info.point), via: info.via && this.xyz(info.via) })
  }
  pickable: T.Mesh[] = []
  moving: { mesh: T.Mesh; curve: T.Curve<T.Vector3>; pulse: T.IUniform<number> }[] = []
  meters: { mesh: T.Mesh; left: number; width: number; start: number; end: number; reverse: boolean }[] = []
  private children: Model[] = []
  private batches = new Map<string, Batch>()
  private textures: T.Texture[] = []
  private patterns = new Map<Surface, T.Texture>()
  origin: V3 = [0, 0, 0]
  anchorX = 0
  anchorZ = 0
  width = 19
  height = 9
  angle = 22
  yaw = 9
  center = 1.45
  metal: string
  wall: string
  edge: string
  glass: string
  active: string
  ink: string
  dim: string
  wire: string
  constructor(
    public light: boolean,
    public science: boolean,
    public hardware = false,
  ) {
    this.metal = light ? '#d9e1e9' : science ? '#253c64' : '#687784'
    this.wall = light ? '#a2aeb9' : science ? '#152743' : '#202a32'
    this.edge = light ? '#ffffff' : '#abbac6'
    this.glass = light ? '#608fea' : science ? '#6094fa' : '#62d8c0'
    this.active = light ? '#008e7a' : mint
    this.ink = light ? '#172e49' : '#e9f6ff'
    this.dim = light ? '#95a5b5' : '#45545e'
    this.wire = light ? '#497fcb' : '#94b3c6'
    if (hardware) {
      this.wall = '#20262d'
      this.metal = light ? '#bcc6c7' : '#7c858c'
      this.edge = '#d7dbd8'
      this.active = light ? '#176b5e' : '#84cfbd'
      this.wire = light ? '#3e536c' : '#97a9ba'
    }
  }
  meter(
    action: string,
    pos: V3,
    width: number,
    color: string,
    start: number,
    end: number,
    reverse: boolean,
  ) {
    const mesh = new T.Mesh(
      new T.BoxGeometry(1, 0.105, 0.018),
      new T.MeshBasicMaterial({ color, toneMapped: false }),
    )
    mesh.position.set(...pos)
    this.meters.push({ mesh, left: pos[0] - width / 2, width, start, end, reverse })
    this.attach(mesh, action)
  }
  private texture(kind: Surface) {
    let map = this.patterns.get(kind)
    if (!map) {
      map = surface(kind)
      this.patterns.set(kind, map)
      this.textures.push(map)
    }
    return map
  }
  surface(action: string, pos: V3, w: number, d: number, kind: 'board' | 'die') {
    const mesh = new T.Mesh(
      new T.PlaneGeometry(w, d),
      new T.MeshStandardMaterial({
        map: this.texture(kind),
        metalness: kind === 'board' ? 0.35 : 0.62,
        roughness: kind === 'board' ? 0.46 : 0.2,
      }),
    )
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(...this.xyz(pos))
    mesh.receiveShadow = true
    this.attach(mesh, action)
  }
  xyz([x, y, z]: V3): V3 {
    return [x + this.origin[0], y + this.origin[1], z + this.origin[2]]
  }
  pin(name: string, action: string, point: V3, dx: number, dy: number, note?: string) {
    this.marks.push({ name, action, point: this.xyz(point), dx, dy, note })
  }
  private attach(mesh: T.Mesh, action = '') {
    this.root.add(mesh)
    if (action) {
      mesh.userData.action = action
      this.pickable.push(mesh)
    }
  }
  // A placed assembly keeps its own instancing, material ownership and pick IDs.
  mount(child: Model, position: V3, scale: number, alias: (s: string) => string) {
    child.finish()
    child.root.position.set(...position)
    child.root.scale.setScalar(scale)
    for (const mesh of child.pickable) {
      if (mesh.userData.actions) mesh.userData.actions = mesh.userData.actions.map(alias)
      else mesh.userData.action = alias(mesh.userData.action)
      this.pickable.push(mesh)
    }
    for (const batch of child.batches.values())
      for (const item of batch.items) item.action = alias(item.action)
    for (const mark of child.marks) {
      const point = mark.point.map((p, i) => position[i] + scale * p) as V3
      this.marks.push({
        ...mark,
        point,
        action: alias(mark.action),
        dx: mark.dx * scale,
        dy: mark.dy * scale,
      })
    }
    this.children.push(child)
    this.root.add(child.root)
  }
  addMesh(mesh: T.Mesh, id: string) {
    this.attach(mesh, id)
  }
  box(action: string, pos: V3, size: V3, color: string, finish: Finish = 'metal', radius = 0) {
    const id = finish + (radius ? size.join() + 'r' + radius : '')
    let batch = this.batches.get(id)
    if (!batch) {
      const geo = radius
        ? new RoundedBoxGeometry(...size, radius > 0.07 ? 3 : 1, radius)
        : new T.BoxGeometry()
      const material =
        finish === 'flat'
          ? new T.MeshBasicMaterial({ toneMapped: false })
          : finish === 'glass'
            ? new T.MeshPhysicalMaterial({
                transparent: true,
                opacity: 0.38,
                roughness: 0.18,
                metalness: 0.18,
                depthWrite: false,
                side: T.DoubleSide,
              })
            : new T.MeshStandardMaterial({
                roughness: finish === 'matte' ? 0.59 : this.hardware ? 0.49 : 0.32,
                roughnessMap: this.hardware && finish === 'metal' ? this.texture('brushed') : null,
                metalness: finish === 'metal' ? (this.hardware ? 0.79 : 0.65) : 0.12,
              })
      batch = { geo, material, items: [] }
      this.batches.set(id, batch)
    }
    batch.items.push({ position: this.xyz(pos), scale: radius ? [1, 1, 1] : size, color, action })
  }
  finish() {
    const mat = new T.Matrix4()
    for (const batch of this.batches.values()) {
      const { geo, material, items } = batch
      const mesh = new T.InstancedMesh(geo, material, items.length)
      mesh.castShadow = mesh.receiveShadow = this.hardware && material instanceof T.MeshStandardMaterial
      batch.mesh = mesh
      mesh.userData.actions = items.map((i) => i.action)
      items.forEach(({ position, scale, color }, i) => {
        mesh.setMatrixAt(i, mat.makeScale(...scale).setPosition(...position))
        mesh.setColorAt(i, new T.Color(color))
      })
      this.root.add(mesh)
      if (mesh.userData.actions.some(Boolean)) this.pickable.push(mesh)
    }
    return this
  }
  // The translucent surface is one grid shader, even when a layer represents thousands of cells.
  plate(
    action: string,
    pos: V3,
    w: number,
    d: number,
    color: string,
    density = 36,
    vertical = false,
    hot = -1,
  ) {
    const geometry = new T.PlaneGeometry(w, d)
    const material = new T.ShaderMaterial({
      uniforms: {
        tint: { value: new T.Color(color) },
        count: { value: new T.Vector2(density, Math.max(1, Math.round((density * d) / w))) },
        selected: { value: hot },
        light: { value: this.light ? 1 : 0 },
      },
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      vertexShader: `varying vec2 p; void main(){p=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 p; uniform vec3 tint; uniform vec2 count; uniform float selected; uniform float light;
      void main(){
        vec2 q=p*count;
        vec2 edge=min(p,1.-p)*count;
        float rim=1.-smoothstep(.015,.08,min(edge.x,edge.y));
        vec2 g=abs(fract(q)-.5);
        float grid=smoothstep(.43,.5,max(g.x,g.y));
        float v=fract(sin(dot(floor(q),vec2(12.9898,78.233)))*43758.545);
        float dotMask=1.-smoothstep(.02,.17,length(g));
        float f=clamp(rim+grid*.40+dotMask*v,0.,1.);
        vec3 c=mix(tint,vec3(1.),f*.56*(1.-light));
        float alpha=.10+.22*v*v+.63*f;
        if(selected>=0. && floor(q.x)==selected){c=vec3(1.,.42,.04);alpha=.96;}
        gl_FragColor=vec4(c,alpha);
        #include <colorspace_fragment>
      }`,
    })
    const mesh = new T.Mesh(geometry, material)
    if (!vertical) mesh.rotation.x = -Math.PI / 2
    mesh.position.set(...this.xyz(pos))
    this.attach(mesh, action)
  }
  shadow(pos: V3, w: number, d: number, color = '#000000', opacity = 0.75) {
    const geo = new T.PlaneGeometry(w, d)
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tint: { value: new T.Color(color) }, strength: { value: opacity } },
      vertexShader:
        'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 p;uniform vec3 tint;uniform float strength;
      void main(){ vec2 r=abs(p-.5)*2.; gl_FragColor=vec4(tint,strength*(1.-smoothstep(.25,1.,max(pow(r.x,2.),pow(r.y,2.)))));
      #include <colorspace_fragment>
      }`,
    })
    const mesh = new T.Mesh(geo, mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(...this.xyz(pos))
    this.attach(mesh)
  }
  text(
    action: string,
    pos: V3,
    w: number,
    h: number,
    content: string,
    fg: string,
    bg?: string,
    top = false,
  ) {
    const c = document.createElement('canvas')
    c.width = Math.max(64, Math.round((w / h) * 96))
    c.height = 96
    // These short-lived glyphs are uploaded once and replaced at every
    // decision. Keep their backing store on the CPU across GL frame swaps.
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    if (bg) {
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, c.width, c.height)
    }
    ctx.fillStyle = fg
    ctx.font = 'bold 68px Arial, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(content, c.width / 2, 51, c.width - 6)
    const map = new T.CanvasTexture(c)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 4
    this.textures.push(map)
    const mesh = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        toneMapped: false,
      }),
    )
    mesh.position.set(...this.xyz(pos))
    if (top) mesh.rotation.x = -Math.PI / 2
    mesh.renderOrder = 4
    this.attach(mesh, action)
  }
  path(action: string, points: V3[], color: string, r = 0.017, flow = false, dashed = false) {
    const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...this.xyz(p))))
    const geo = new T.TubeGeometry(curve, 56, r, 6)
    const pulse = { value: flow ? 0.35 : -1 }
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        transparent: true,
        uniforms: {
          pulse,
          tint: { value: new T.Color(color) },
          repeatN: { value: dashed ? curve.getLength() * 5 : 0 },
        },
        vertexShader:
          'varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec2 p;uniform vec3 tint;uniform float repeatN; uniform float pulse;
      void main(){if(repeatN>0. && fract(p.x*repeatN)>.54)discard;float wave=1.-smoothstep(.005,.125,abs(p.x-pulse));
      gl_FragColor=vec4(mix(tint,vec3(1.),wave*.89),.94);
      #include <colorspace_fragment>
      }`,
      }),
    )
    this.attach(mesh)
    if (action) {
      const hit = new T.Mesh(
        new T.TubeGeometry(curve, 32, Math.max(0.08, r), 4),
        new T.MeshBasicMaterial({ visible: false }),
      )
      this.attach(hit, action)
    }
    if (flow) {
      const trail = new T.Mesh(
        new T.TubeGeometry(curve, 48, r * 3.8, 8),
        new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false }),
      )
      this.attach(trail)
      const data = new T.Mesh(
        new T.BoxGeometry(0.105, 0.085, 0.105),
        new T.MeshBasicMaterial({ color: this.light ? '#094b8c' : '#f0fff9' }),
      )
      data.position.copy(curve.getPoint(0.35))
      this.moving.push({ mesh: data, curve, pulse })
      this.attach(data, action)
    }
    return curve
  }
  highlight(id: string) {
    for (const child of this.children) child.highlight(id)
    const color = new T.Color(),
      accent = new T.Color(this.hardware ? '#deab72' : this.light ? '#335a70' : '#c1e6f5')
    for (const { items, mesh } of this.batches.values()) {
      if (!mesh) continue
      items.forEach((item, index) => {
        color.set(item.color)
        if (id && item.action === id) color.lerp(accent, this.hardware ? 0.28 : 0.25)
        mesh.setColorAt(index, color)
      })
      mesh.instanceColor!.needsUpdate = true
    }
  }
  dispose() {
    for (const child of this.children) {
      this.root.remove(child.root)
      child.dispose()
    }
    this.root.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose()
        o.material.dispose()
        if (o instanceof T.InstancedMesh) o.dispose()
      }
    })
    this.textures.forEach((t) => t.dispose())
  }
}
