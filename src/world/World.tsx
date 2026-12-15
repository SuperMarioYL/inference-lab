import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import * as T from 'three'
import type { Shot } from '../flow/useFollow'
import type { Journey } from '../flow/useJourney'
import type { Model } from '../scene/model'
import { frameFor, placeNotes } from '../scene/Annotations'
import { projectLabels } from '../scene/DiagramLabels'
import { positionTags } from '../scene/FollowTags'
import { buildCloseup, keyframes, selectCloseup } from '../scene/closeup'
import { releaseGraph } from '../scene/followGeometry'
import { sourceHint } from '../flow/hints'
import type { Selection } from './selection'
import { equipment } from './server'
import { assembly } from './spatial'
import { atmosphere, dispose, v, type Hit } from './geometry'
import { projectNotes } from './labels'
import { flowPath } from './flowPath'
import { layerOf } from '../guide/flow'
import type { SceneMotion } from '../guide/Playback'
import type { Rig } from './useCamera'
import { frame, layerDistance, spatialView, type Viewpoint } from './viewpoint'

type Props = {
  j: Journey
  playback?: SceneMotion
  packet: RefObject<HTMLSpanElement | null>
  rig: Rig
  asset: T.Group
  s: Selection
  model: Model | null
  shot: Shot | null
  tags: RefObject<HTMLDivElement | null>
  keys: RefObject<HTMLDivElement | null>
  labels: RefObject<HTMLDivElement | null>
  notes: RefObject<HTMLDivElement | null>
  glyphs: RefObject<SVGSVGElement | null>
  hover: (s: string) => void
}

function stationHit(ray: T.Raycaster, objects: T.Object3D[]) {
  for (const { object, instanceId } of ray.intersectObjects(objects, true)) {
    let node: T.Object3D | null = object
    let pick: Hit | undefined = instanceId === undefined ? undefined : object.userData.picks?.[instanceId]
    while (node && node.visible) {
      if (!pick?.action && node.userData.action) pick = node.userData as Hit
      node = node.parent
    }
    if (node || !pick?.action) continue
    return { pick, object, instanceId }
  }
}

function diagramHit(model: Model, ray: T.Raycaster) {
  for (const { object, instanceId, uv } of ray.intersectObjects(model.pickable, false)) {
    const id = instanceId === undefined ? object.userData.action : object.userData.actions[instanceId]
    if (!id) continue
    if (uv && object.userData.grid) {
      const [w, h, head, current] = object.userData.grid
      if (current === head)
        return `cell:${head}:${Math.min(h - 1, Math.floor((1 - uv.y) * h))}:${Math.min(w - 1, Math.floor(uv.x * w))}`
    }
    return id as string
  }
  return ''
}

const pose = (c: T.PerspectiveCamera, t: T.Vector3): Viewpoint => ({
  position: c.position.clone(),
  target: t.clone(),
  fov: c.fov,
})
const ease = (k: number) => k * k * (3 - 2 * k)
export function World(props: Props) {
  const { j, rig, asset, s, model, labels, keys, tags, glyphs, notes } = props
  const { size, camera, gl, invalidate } = useThree()
  const camera3 = camera as T.PerspectiveCamera
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null)
  const hw = useMemo(() => equipment(asset, s.trace), [asset, s.trace])
  const background = useMemo(() => atmosphere(hw.root, j.light), [hw, j.light])
  useLayoutEffect(() => () => hw.dispose(), [hw])
  const world = useMemo(() => assembly(s, hw, j.light), [s, hw, j.light])
  const shot = props.shot
  const plan = shot?.plan
  const macro = useMemo(() => {
    if (!plan) return null
    hw.spread(0)
    const part = buildCloseup(plan, hw, layerDistance(rig.gap, size.width / size.height))
    return { part, path: keyframes(part) }
  }, [plan, hw, rig.gap, size.width, size.height])
  useLayoutEffect(() => () => dispose(world.root), [world])
  useLayoutEffect(
    () => () => {
      if (macro) releaseGraph(macro.part.root)
    },
    [macro],
  )
  const display = frameFor(
    size,
    model ?? { width: 16, height: 9 },
    !!model && model.notes.length > 0 && j.annotated,
    true,
  )
  useLayoutEffect(() => {
    const el = notes.current
    if (!el || !model) return
    el.dataset.mode = display.mode
    el.style.setProperty('--measure', display.width + 'px')
  }, [model, display.width, display.mode, notes])
  useLayoutEffect(() => invalidate(), [j.view.fraction, shot?.frame.u, j.annotated, invalidate])
  const latest = useRef(props)
  latest.current = props
  const motion = useRef({
    phase: 1,
    command: '',
    from: pose(camera3, v()),
    goal: pose(camera3, v()),
    manual: false,
    model: 0,
    tensor: 0,
    math: 0,
    spread: 0,
    picker: '',
    lastRig: rig.camera,
  })
  const projection = useMemo(() => new T.Matrix4(), [])
  const lens = rig.visible
    ? rig.lens
    : j.focus === 'chip'
      ? 'chip'
      : j.focus === 'fleet'
        ? 'network'
        : 'hardware'
  const mode = shot
    ? j.touring
      ? 'closeup'
      : 'short'
    : model
      ? 'study'
      : rig.landing
        ? 'launch'
        : j.touring
          ? 'tour'
          : 'machine'
  const command = [
    mode,
    rig.guide?.op,
    shot ? 'macro' : lens,
    rig.top,
    rig.gap,
    j.camera.id,
    j.tracking.resetId,
    !!j.spread,
    size.width,
    size.height,
    model?.anchorX,
    model?.center,
    model?.width,
    model?.height,
    model?.angle,
    model?.yaw,
    model?.anchorZ,
    display.zoom,
  ].join('/')
  useLayoutEffect(() => {
    invalidate()
    gl.shadowMap.needsUpdate = true
    const m = motion.current,
      orb = controls.current
    if (!orb) return
    if (command === m.command && m.lastRig === rig.camera) return
    const returning = rig.visible && m.command.startsWith('study/') && !!j.camera.restore
    const keep = rig.visible && rig.camera?.orbit && !returning
    const instant = !m.command || matchMedia('(prefers-reduced-motion: reduce)').matches
    const restore = rig.visible
      ? returning
        ? j.camera.restore
        : rig.camera?.restore
      : shot
        ? j.tracking.orbit.current
        : j.camera.restore
    m.from = pose(camera3, orb.target)
    m.phase = instant ? 1 : 0
    m.manual = !!keep || !!(shot && restore)
    m.command = command
    m.lastRig = rig.camera
    if (keep) {
      m.phase = 1
      return
    }
    if (restore) {
      m.goal = {
        position: v().fromArray(restore.position),
        target: v().fromArray(restore.target),
        fov: restore.fov,
      }
      if (shot) {
        m.manual = false
      }
    } else if (model) {
      const center = v(model.anchorX, model.center, 1.77)
      // A long focal length keeps the inspectable matrix plane readable.
      const fov = (2 * Math.atan(size.height / (2 * display.zoom * 80)) * 180) / Math.PI
      m.goal = frame(center, model.yaw, model.angle, 80, fov)
    } else m.goal = spatialView(rig, lens, s, hw, size, j.spread ? 1 : 0)
  }, [command, rig.camera, macro, world, invalidate, j.annotated])
  useLayoutEffect(() => {
    const canvas = gl.domElement
    const controller = new AbortController()
    const signal = controller.signal
    const ray = new T.Raycaster()
    ray.params.Line.threshold = 0.034
    let paint: { mesh: T.InstancedMesh; index: number; color: T.Color } | null = null
    function clearPick() {
      if (!paint) return
      paint.mesh.setColorAt(paint.index, paint.color)
      paint.mesh.instanceColor!.needsUpdate = true
      paint = null
      invalidate()
    }
    function hit(e: PointerEvent) {
      const { j, rig, model } = latest.current
      const rect = canvas.getBoundingClientRect()
      ray.setFromCamera(
        new T.Vector2(
          (2 * (e.clientX - rect.x)) / rect.width - 1,
          1 - (2 * (e.clientY - rect.y)) / rect.height,
        ),
        camera,
      )
      const sh = latest.current.shot
      if (macro && sh) return selectCloseup(macro.part, ray, j, sh)
      if (model) {
        const id = diagramHit(model, ray)
        if (!id) return
        if (motion.current.picker !== id) {
          model.highlight(id)
          motion.current.picker = id
          invalidate()
        }
        return { label: model.hints.get(id) ?? sourceHint(id, j), activate: () => j.pick(id) }
      }
      const target = stationHit(ray, [world.root, hw.root])
      if (!target) return
      const { pick: result, object, instanceId } = target
      if (paint?.mesh !== object || paint.index !== instanceId) {
        clearPick()
        if (object instanceof T.InstancedMesh && object.instanceColor && instanceId !== undefined) {
          const color = new T.Color()
          object.getColorAt(instanceId, color)
          paint = { mesh: object, index: instanceId, color }
          object.setColorAt(instanceId, color.clone().lerp(new T.Color('#82bfff'), 0.54))
          object.instanceColor.needsUpdate = true
          invalidate()
        }
      }
      return {
        label: result.hint ?? sourceHint(result.action, j),
        activate: () => {
          if (!rig.visible) {
            const [key, n] = result.action.split(':')
            if (key === 'chip' || key === 'hbm') return j.pick((key === 'chip' ? 'rank:' : 'bank:') + n)
            if (key === 'rack') return j.pick('explode')
          }
          rig.pick(result.action)
        },
      }
    }
    let down: number[] | undefined,
      drag = false
    const leave = () => {
      clearPick()
      if (motion.current.picker) {
        latest.current.model?.highlight('')
        motion.current.picker = ''
        invalidate()
      }
      canvas.style.cursor = 'grab'
      latest.current.hover('')
    }
    const manual = () => {
      motion.current.manual = true
      motion.current.phase = 1
      latest.current.rig.manual()
    }
    canvas.addEventListener('wheel', manual, { passive: true, signal })
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        leave()
        drag = false
        down = [e.clientX, e.clientY]
        if (!e.isPrimary) {
          manual()
          drag = true
        }
      },
      { signal },
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (down && e.buttons) {
          if (!drag && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 3) {
            manual()
            drag = true
          }
          return
        }
        if (latest.current.j.tracking.moving || e.buttons) return
        const result = hit(e)
        if (!result) return leave()
        canvas.style.cursor = 'pointer'
        latest.current.hover(result.label)
      },
      { signal },
    )
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (down && !drag && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 4) hit(e)?.activate()
        down = undefined
      },
      { signal },
    )
    canvas.addEventListener(
      'pointercancel',
      () => {
        down = undefined
      },
      { signal },
    )
    canvas.addEventListener('pointerleave', leave, { signal })
    return () => {
      controller.abort()
      clearPick()
    }
  }, [gl, camera, macro, hw, world, invalidate])
  const guided = !!props.playback
  const path = useMemo(() => (guided ? flowPath(j.light) : null), [guided, j.light])
  useLayoutEffect(
    () => () => {
      if (path) dispose(path.root)
    },
    [path],
  )
  useLayoutEffect(() => invalidate(), [props.playback, invalidate])
  useFrame((_, dt) => {
    const orb = controls.current,
      m = motion.current
    if (!orb) return
    const frameSeconds = Math.min(0.042, dt)
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const k = reduce || m.phase === 1 ? 1 : Math.min(1, frameSeconds * 9.7)
    function adjust(key: 'model' | 'math' | 'tensor' | 'spread', show: boolean) {
      const end = +show
      m[key] = T.MathUtils.lerp(m[key], end, k)
      if (Math.abs(m[key] - end) < 0.002) m[key] = end
      else invalidate()
    }
    const detailLens = lens === 'overview' ? props.playback?.beat.lens : lens
    adjust('model', lens === 'model' || lens === 'attention')
    adjust('math', detailLens === 'attention')
    adjust('tensor', detailLens === 'tensor')
    adjust('spread', j.spread && !shot)
    let time = j.tracking.shot?.frame.time ?? j.time
    const playback = props.playback
    const fraction = playback?.advance(frameSeconds) ?? 0
    if (playback) {
      const task = playback.beat.task
      // Sample just before the right-open boundary when inspecting a completed leg.
      if (task) time = T.MathUtils.lerp(task.start, task.end, Math.min(fraction, 1 - 1e-7))
      else time = s.event.at
      if (playback.playing && fraction < 1) invalidate()
    }
    world.update(
      time,
      layerDistance(rig.gap, size.width / size.height),
      m.spread,
      m.model,
      m.tensor,
      m.math,
      lens,
      rig.top && rig.visible,
      !!model,
      !!shot,
    )
    hw.root.visible = !model
    const shade = shot
      ? 0.87 * T.MathUtils.smoothstep(shot.frame.u, 3.35, 5.93)
      : lens === 'execution'
        ? 0.47
        : lens === 'data'
          ? 0.71
          : lens === 'groups'
            ? 0.924
            : lens === 'tensor' || lens === 'attention' || lens === 'model'
              ? 0.845
              : 0
    if (!playback || lens !== 'overview') {
      background.value = T.MathUtils.lerp(background.value, shade, k)
      if (Math.abs(background.value - shade) > 0.004) invalidate()
    }
    gl.shadowMap.autoUpdate = false
    if (gl.shadowMap.enabled && (m.spread !== Number(j.spread) || m.phase < 1 || shot))
      gl.shadowMap.needsUpdate = true
    if (macro && shot) {
      macro.part.place(shot.frame.u)
      macro.part.store.update(shot.frame)
      macro.part.compute?.update(shot.frame, j.light)
      macro.part.root.updateMatrixWorld()
      if (!m.manual && (!j.tracking.orbit.current || j.touring)) {
        const destination = macro.path(shot.frame.u, size.width, size.height)
        m.goal = { ...destination, fov: 36 }
      }
    }
    if (!m.manual) {
      const anchor = rig.guide && rig.camera?.anchor
      if (anchor) {
        // Anchors move as the shelves fan out and as the selected word changes.
        m.goal.position.sub(m.goal.target)
        m.goal.target.copy(world.anchors[anchor])
        m.goal.position.add(m.goal.target)
      }
      m.phase = Math.min(1, m.phase + frameSeconds * (mode === 'tour' ? 1.32 : 1.95))
      const a = ease(m.phase)
      camera3.position.lerpVectors(m.from.position, m.goal.position, a)
      orb.target.lerpVectors(m.from.target, m.goal.target, a)
      camera3.fov = T.MathUtils.lerp(m.from.fov, m.goal.fov, a)
      camera3.updateProjectionMatrix()
      camera3.lookAt(orb.target)
      camera3.updateMatrixWorld()
      if (m.phase < 1) invalidate()
      else if (j.tracking.shot && j.tracking.orbit.current) m.manual = true
    }
    if (path && playback) {
      const { beat } = playback
      path.root.visible = lens === beat.lens || lens === 'overview'
      if (path.root.visible) {
        if (lens === 'overview') {
          const layers = [layerOf[beat.from], layerOf[beat.to], beat.via && layerOf[beat.via]]
          for (const key of ['model', 'execution', 'data'] as const)
            world.treatment[key].value = layers.includes(key) ? 0 : 0.34
          background.value = layers.includes('hardware') ? 0 : 0.19
        }
        world.connections.visible = false
        world.traffic.visible = beat.kind === 'copy'
        path.update(world, beat, fraction, camera3, size, props.packet.current)
      } else if (props.packet.current) props.packet.current.style.visibility = 'hidden'
    }
    j.pose.current = {
      position: camera3.position.toArray(),
      target: orb.target.toArray(),
      fov: camera3.fov,
    }
    if (j.tracking.shot && m.manual) j.tracking.orbit.current = j.pose.current
    if (shot && macro && tags.current && j.annotated)
      positionTags(tags.current, macro.part, shot, camera3, size)
    if (keys.current)
      projectNotes(keys.current, world, camera3, size.width, size.height, rig.landing || !!rig.guide)
    if (model) {
      for (const bar of model.meters) {
        const u = T.MathUtils.clamp((time - bar.start) / (bar.end - bar.start), 0, 1)
        bar.mesh.visible = u > 0
        bar.mesh.scale.x = bar.width * u
        bar.mesh.position.x = bar.left + bar.width * (bar.reverse ? 1 - u / 2 : u / 2)
      }
      for (const item of model.moving) {
        const interval = item.mesh.userData.interval
        const u = interval ? (time - interval[0]) / (interval[1] - interval[0]) : j.view.fraction
        item.mesh.visible = u >= 0 && u <= 1
        item.pulse.value = item.mesh.visible ? u : -1
        item.mesh.position.copy(item.curve.getPointAt(T.MathUtils.clamp(u, 0, 1)))
      }
      model.root.updateWorldMatrix(true, false)
      projection
        .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        .multiply(model.root.matrixWorld)
      if (glyphs.current) projectLabels(glyphs.current, model, projection, size)
      if (notes.current) placeNotes(notes.current, model, projection, size, display)
      if (labels.current) placePins(labels.current, model, camera3, size, display.zoom)
    }
  })
  return (
    <>
      <primitive object={hw.root} dispose={null} />
      {path && <primitive object={path.root} dispose={null} />}
      <primitive object={world.root} dispose={null} />
      {macro && <primitive object={macro.part.root} dispose={null} />}
      {model && <primitive object={model.root} dispose={null} />}
      <OrbitControls
        ref={controls}
        enablePan
        enableDamping={false}
        rotateSpeed={0.62}
        minDistance={1.28}
        maxDistance={240}
        maxPolarAngle={Math.PI * 0.499}
        minPolarAngle={0.012}
        onChange={() => invalidate()}
      />
    </>
  )
}

function placePins(
  root: HTMLDivElement,
  model: Model,
  view: T.PerspectiveCamera,
  size: { width: number; height: number },
  zoom: number,
) {
  const labels = { current: root }
  const v = new T.Vector3()
  const isNarrow = size.width < 610

  const used: number[][] = []

  model.marks.forEach((mark, i) => {
    const el = labels.current?.children[i] as HTMLElement | undefined
    if (!el) return
    const [line, button] = el.children as HTMLCollectionOf<HTMLElement>
    v.set(...mark.point).project(view)
    const x = ((1 + v.x) * size.width) / 2,
      y = ((1 - v.y) * size.height) / 2
    const w = button.offsetWidth,
      h = button.offsetHeight
    const dx = mark.dx * zoom,
      dy = mark.dy * zoom
    const left = Math.max(4, Math.min(size.width - w - 4, x + dx - (dx < -5 ? w : dx > 5 ? 0 : w * 0.5)))
    let top = Math.max(3, Math.min(size.height - h - 3, y + dy - h / 2))
    for (const [a, b, c, d] of used) {
      if (left + w + 5 > a && left < c + 5 && top + h + 4 > b && top < d + 4)
        top = (dy < 0 && b > h + 5) || d + h + 5 > size.height ? b - h - 5 : d + 5
    }
    const visible =
      x >= 0 && y >= 0 && x <= size.width && y <= size.height && top >= 0 && top + h < size.height
    el.style.visibility = visible ? 'visible' : 'hidden'
    if (!visible) return
    used.push([left, top, left + w, top + h])
    const ex = Math.min(left + w - 4, Math.max(left + 4, x)),
      ey = Math.min(top + h, Math.max(top, y))
    const len = Math.hypot(ex - x, ey - y)
    button.style.transform = `translate(${left}px,${top}px)`
    line.style.transform = `translate(${x}px,${y}px) rotate(${Math.atan2(ey - y, ex - x)}rad)`
    line.style.width = Math.max(0, len - (isNarrow ? 2 : 5)) + 'px'
  })
}
