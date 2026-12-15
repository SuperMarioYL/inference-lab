import { useMemo, useState, useLayoutEffect, useRef, useEffect } from 'react'
import * as T from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { studio } from './studio'
import { project } from './requestWorld'
import { webGL } from './capability'
import { focusNames, levels } from '../flow/trace'
import type { Journey } from '../flow/useJourney'
import { Annotations } from './Annotations'
import { DiagramLabels } from './DiagramLabels'
import FollowTags from './FollowTags'
import { Labels } from '../world/labels'
import { World } from '../world/World'
import type { SceneMotion } from '../guide/Playback'
import { closeupPhase } from '../flow/tour'
import { buildFollow, findCopy, sampleFollow } from '../flow/follow'
import { serverAsset } from '../world/server'
import type { Rig } from '../world/useCamera'

function Studio({ j }: { j: Journey }) {
  const { gl, scene, invalidate } = useThree()
  useLayoutEffect(() => {
    const texture = studio(gl)
    scene.environment = texture.texture
    scene.environmentIntensity = 0.91
    gl.shadowMap.enabled = true
    gl.shadowMap.type = T.PCFSoftShadowMap
    gl.toneMapping = T.ACESFilmicToneMapping
    return () => {
      scene.environment = null
      texture.dispose()
    }
  }, [gl, scene])
  useLayoutEffect(() => {
    gl.toneMappingExposure = j.light ? 1.22 : 1.14
    invalidate()
  }, [gl, j.light, invalidate])
  return (
    <>
      {' '}
      <ambientLight intensity={j.light ? 0.55 : 0.275} />
      <directionalLight
        castShadow
        position={[-6, 11, -4]}
        color="#fff0dc"
        intensity={2.28}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-12}
        shadow-camera-right={12}
        shadow-camera-top={11}
        shadow-camera-bottom={-11}
        shadow-camera-far={42}
        shadow-bias={-0.00008}
        shadow-normalBias={0.012}
      />
      <directionalLight position={[3, 6, 5]} intensity={1.04} color="#c2d9ef" />
    </>
  )
}

export default function Stage({ j, rig, playback }: { j: Journey; rig: Rig; playback?: SceneMotion }) {
  const s = rig.selection
  const phase = closeupPhase(j.sample.cue, j.sample.portion)
  const watch =
    j.touring && phase !== undefined && (!rig.camera || (rig.camera.orbit && rig.lens === j.sample.cue.lens))
  const detail = useMemo(() => {
    if (!watch || !s.readsHistory || !s.info.usable) return
    const match = findCopy(s.trace, s.target)
    if (match?.consumer === s.event && match.identity === s.info.location)
      return buildFollow(s.trace, s.target, match)
  }, [s, watch])
  const shot =
    j.tracking.shot ??
    (detail && phase !== undefined ? { plan: detail, frame: sampleFollow(detail, phase) } : null)
  const tags = useRef<HTMLDivElement>(null)
  const keys = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const notesRef = useRef<HTMLDivElement>(null)
  const glyphs = useRef<SVGSVGElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const packet = useRef<HTMLSpanElement>(null)
  const [asset, setAsset] = useState<T.Group | null>()
  useEffect(() => {
    serverAsset.then(setAsset)
  }, [])
  const [lost, lose] = useState(false)
  const [text, hint] = useState('')
  const showDiagram = !webGL || asset === null || (!shot && !rig.visible && levels[j.focus] >= 2)
  const model = useMemo(
    () => (showDiagram ? project(j) : null),
    [
      showDiagram,
      j.trace,
      j.focus,
      j.view.study,
      j.event,
      j.target,
      j.light,
      j.spread,
      j.setup,
      j.inspectJob,
      j.nodeName,
      j.projection,
      j.attention,
      j.byteProbe,
      j.point,
    ],
  )
  useLayoutEffect(() => () => model?.dispose(), [model])
  useLayoutEffect(() => hint(''), [model, shot?.frame.step, s])
  const showLabels = webGL && !shot && (j.setup || j.annotated)
  const annotated = showLabels && !!model && model.notes.length > 0
  const caption = j.byteProbe
    ? j.byteProbe.caption +
      ' · ' +
      (j.byteProbe.bits === null ? '无可用数据' : '0x' + j.byteProbe.bits.toString(16).padStart(4, '0'))
    : focusNames[j.focus]
  return (
    <div
      className={'stage request-world world-' + (shot ? 'follow' : j.focus)}
      role="region"
      aria-label={rig.guide ? rig.guide.name + ' · 三维场景' : shot ? '三维数据跟拍' : caption}
      data-view={shot ? 'follow' : rig.visible ? rig.lens : j.focus}
      data-world={asset ? 'ready' : asset === null ? 'fallback' : 'loading'}
      data-track={s.info.location ?? 'unbound'}
      data-clock={j.tracking.shot?.frame.time ?? j.time}
      data-lens={rig.lens}
      data-from={playback?.beat.from}
      data-to={playback?.beat.to}
      data-via={playback?.beat.via}
      data-anchor={rig.camera?.anchor}
      data-camera={rig.camera ? 'held' : 'auto'}
      data-follow-step={shot?.frame.step}
      data-page={shot?.plan.identity ?? s.info.location ?? undefined}
      data-guides={model ? model.notes.length + model.marks.length : 4}
      data-depth={levels[j.focus]}
      onPointerMove={(e) => {
        if (!tip.current || e.buttons) return
        const bounds = e.currentTarget.getBoundingClientRect()
        const x = e.clientX - bounds.x,
          y = e.clientY - bounds.y
        tip.current.style.setProperty('--pointer-x', x + 'px')
        const gap = !shot && j.focus === 'forward' ? Math.min(62, bounds.width * 0.06) : 17
        const below = y < 70 || (y > bounds.height / 2 && y + gap + 50 < bounds.height)
        tip.current.style.top = (below ? y + gap : y - gap) + 'px'
        tip.current.style.transform = below ? 'translateX(-50%)' : 'translate(-50%,-100%)'
      }}
    >
      {webGL && asset !== null ? (
        <Canvas
          camera={{ fov: 31, near: 0.025, far: 360, position: [0, 6, 28] }}
          dpr={[1, 1.7]}
          frameloop="demand"
          resize={{ debounce: { scroll: 0, resize: 0 } }}
          flat
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener('webglcontextlost', () => lose(true))
            gl.domElement.addEventListener('webglcontextrestored', () => lose(false))
          }}
        >
          <Studio j={j} />
          {asset && (
            <World
              j={j}
              packet={packet}
              playback={playback}
              shot={shot}
              rig={rig}
              asset={asset}
              model={model}
              s={s}
              labels={labels}
              glyphs={glyphs}
              notes={notesRef}
              tags={tags}
              keys={keys}
              hover={hint}
            />
          )}
        </Canvas>
      ) : (
        model && (
          <div className="plain-scene">
            <b>{focusNames[j.focus]} · 二维部件目录</b>
            <small>{webGL ? '硬件模型无法载入。' : 'WebGL 2 不可用，'}仍可查看请求状态和详细计算。</small>
            <div>
              {model.notes.map((n) => (
                <button key={n.dock} title={n.body} onClick={() => j.pick(n.action)}>
                  {n.title}
                </button>
              ))}
              {!model.notes.length &&
                model.marks.map((p, i) => (
                  <button key={i} onClick={() => j.pick(p.action)} data-object={p.action}>
                    {p.name}
                  </button>
                ))}
            </div>
            {!j.setup && (
              <div>
                {j.event.state.pages.map((p) => (
                  <button key={p.id} onClick={() => j.pick(`page:${p.block}:${p.group}`)}>
                    G{p.group} B{p.block} → P{p.id}
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      )}
      {asset === undefined && webGL && <span className="metal-loading">正在装配服务器…</span>}
      {asset && !model && showLabels && (
        <Labels overlay={keys} s={s} j={j} rig={rig} time={j.time} beat={playback?.beat} />
      )}
      {playback?.beat.payload && (
        <span ref={packet} className="flow-packet" aria-hidden="true">
          {playback.beat.payload}
        </span>
      )}
      {lost && <p className="lost">正在恢复图形上下文</p>}
      {shot && j.annotated && <FollowTags j={j} overlay={tags} />}
      {webGL && !shot && model && model.ticks.size > 0 && <DiagramLabels model={model} svg={glyphs} />}
      {annotated && model && <Annotations j={j} model={model} notesRef={notesRef} />}
      {showLabels && model && !annotated && (
        <div className="labels" ref={labels}>
          {model.marks.map((p, i) => (
            <div style={{ visibility: 'hidden' }} key={p.action + '-' + i}>
              <i />
              <button
                data-object={p.action}
                onPointerEnter={() => hint(p.name)}
                onPointerLeave={() => hint('')}
                onClick={() => j.pick(p.action)}
              >
                {p.name}
                {p.note && <small>{p.note}</small>}
              </button>
            </div>
          ))}
        </div>
      )}
      <span ref={tip} className="world-tip" role="status" hidden={!text || j.tracking.moving}>
        {text}
      </span>
    </div>
  )
}
