import { useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react'
import * as T from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { Line, OrbitControls } from '@react-three/drei'
import { RotateCcw } from 'lucide-react'
import { webGL } from '../scene/capability'
import { serverAsset, equipment, type Equipment } from '../world/server'
import type { Inspect } from '../flow/inspect'
import type { Engine } from '../flow/resources'
import { seq } from '../atlas/address'
import { useWalkView } from './useWalk'
import type { RequestTrace } from '../flow/trace'

const blue = '#3171db',
  amber = '#ee883e',
  teal = '#178876'

function Slots({
  size,
  slot,
  ready,
  written,
  pick,
}: {
  size: number
  slot: number
  ready: number
  written: boolean
  pick: (i: number) => void
}) {
  const ref = useRef<T.InstancedMesh>(null)
  const cols = Math.min(16, size),
    rows = Math.ceil(size / cols)
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    const tiles = ref.current!
    const obj = new T.Object3D()
    for (let i = 0; i < size; i++) {
      const chosen = i === slot
      const h = chosen ? 0.96 : i < ready ? 0.36 : 0.17
      obj.position.set((i % cols) - (cols - 1) / 2, h / 2, Math.floor(i / cols) - (rows - 1) / 2)
      obj.scale.set(0.91, h, 0.9)
      obj.updateMatrix()
      tiles.setMatrixAt(i, obj.matrix)
      tiles.setColorAt(i, new T.Color(chosen ? (written ? teal : amber) : i < ready ? blue : '#c4d0df'))
    }
    tiles.instanceMatrix.needsUpdate = true
    tiles.instanceColor!.needsUpdate = true
    invalidate()
  }, [size, slot, cols, rows, ready, written, invalidate])
  return (
    <group scale={Math.min(1.6, 14 / cols, 7 / rows)}>
      <mesh position={[0, -0.11, 0]}>
        <boxGeometry args={[cols + 0.36, 0.2, rows + 0.4]} />
        <meshStandardMaterial color="#96abc7" />
      </mesh>
      <instancedMesh
        ref={ref}
        args={[undefined, undefined, size]}
        onClick={(e) => {
          if (e.delta <= 3 && e.instanceId !== undefined) pick(e.instanceId)
        }}
      >
        <boxGeometry />
        <meshStandardMaterial roughness={0.65} />
      </instancedMesh>
    </group>
  )
}
function ViewCamera({ width, height, kind }: { width: number; height: number; kind: 'page' | 'host' }) {
  const { size, camera, invalidate } = useThree()
  const { j } = useWalkView()
  const memory = j.walkCameras
  const zoom = Math.min(size.width / width, size.height / height)
  useLayoutEffect(() => {
    const saved = memory.current[kind]
    camera.zoom = zoom * (saved?.scale ?? 1)
    if (saved) camera.position.fromArray(saved.position)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    invalidate()
  }, [zoom, camera, invalidate, memory, kind])
  return (
    <OrbitControls
      enablePan={false}
      enableDamping={false}
      minPolarAngle={0.1}
      maxPolarAngle={1.5}
      onEnd={() => {
        memory.current[kind] = { position: camera.position.toArray(), scale: camera.zoom / zoom }
      }}
    />
  )
}
export function PageSlice({ info: i, written }: { info: Inspect; written: boolean }) {
  const { r, e, j, t, pin, symbol, bind } = useWalkView()
  const [reset, restore] = useState(0)
  const size = r.scenario.block,
    start = i.block * size
  const end = Math.min(size, e.work![1] - start)
  const ready = Math.max(0, Math.min(size, e.work![0] - start))
  const select = (index: number) => {
    const at = start + index
    if (index === i.slot) bind(written ? 'slot_mapping' : 'slot_ids')
    else if (index < end) pin({ token: at, ...(at >= e.work![0] ? { query: at } : {}) })
  }
  return (
    <div
      className="dbg-slice"
      data-highlight={['slot_ids', 'block_offsets', 'block_numbers', 'slot_mapping'].includes(symbol)}
    >
      <div className="dbg-flex">
        <b>
          显存页 P{i.ref?.id} · L{t.layer} · 头 {t.head}
        </b>
        <span>
          {size} 格 · 选中第 {i.slot + 1} 格
        </span>
      </div>
      {webGL ? (
        <div className="dbg-canvas" onPointerDown={j.pause} onWheel={j.pause}>
          <Canvas
            key={reset}
            orthographic
            camera={{ position: [4, 13, 14], near: 0.01, far: 100 }}
            frameloop="demand"
            dpr={[1, 1.6]}
          >
            <ambientLight intensity={1.8} />
            <directionalLight position={[-4, 9, 5]} intensity={1.9} />
            <ViewCamera width={17} height={8.1} kind="page" />
            <Slots slot={i.slot} ready={ready} written={written} size={size} pick={select} />
          </Canvas>
          <button
            className="dbg-reset"
            title="复位视角"
            onClick={() => {
              delete j.walkCameras.current.page
              restore((x) => x + 1)
            }}
          >
            <RotateCcw />
          </button>
        </div>
      ) : (
        <div className="dbg-flat-page">
          {seq(size).map((k) => (
            <button key={k} onClick={() => select(k)} aria-pressed={k === i.slot}>
              {k + 1}
            </button>
          ))}
        </div>
      )}
      <div className="dbg-legend">
        <span data-kind={written ? 'written' : 'pending'}>
          {written ? '本层已写入，等待整轮确认' : '空间已分配，数据尚未写入'}
        </span>
        {!!ready && <span>此前已写 {ready} 格</span>}
      </div>
    </div>
  )
}

function routePoint(hw: Equipment, name: string, engine: Engine, rank: number) {
  const side = name === 'E' ? 'E' : name === 'P' ? 'P' : name === 'D' ? 'D' : engine
  const unit = hw.station(side, rank)
  const tag =
    name === 'DRAM' ? 'Host' : name === 'Posix' || name === '3FS' || name === 'Mooncake' ? 'SSD' : 'HBMAnchor'
  return hw.anchor(unit, tag, rank)
}
type TransferProps = {
  asset: T.Group
  run: RequestTrace
  rank: number
  engine: Engine
  from: string
  to: string
  amount: number
  pick: (label: string) => void
}
function Hardware({ asset, run, rank, engine, from, to, amount, pick }: TransferProps) {
  const hw = useMemo(() => equipment(asset, run), [asset, run])
  useEffect(() => () => hw.dispose(), [hw])
  const path = useMemo(() => {
    const a = routePoint(hw, from, engine, rank)
    const b = routePoint(hw, to, engine, rank)
    if (from === 'collective' && run.plan.rankCount > 1)
      b.copy(routePoint(hw, to, engine, (rank + 1) % run.plan.rankCount))
    const middle = a.clone().lerp(b, 0.5)
    middle.y += 3.7 * hw.scale
    return new T.QuadraticBezierCurve3(a, middle, b)
  }, [hw, from, to, rank, engine, run])
  const points = useMemo(() => path.getPoints(50), [path])
  const center = useMemo(() => new T.Box3().setFromObject(hw.root).getCenter(new T.Vector3()), [hw])
  const width = hw.stations.length === 1 ? 14.5 : 19
  return (
    <>
      <ViewCamera
        kind="host"
        width={width}
        height={Math.max(8.5, hw.rows * run.scenario.dp * hw.scale * 6 + 3)}
      />
      <group position={center.clone().negate()}>
        <primitive
          object={hw.root}
          dispose={null}
          onClick={(e: { object: T.Object3D; delta: number }) => {
            if (e.delta > 3) return
            let ref: T.Object3D | null = e.object
            while (ref && !ref.userData.hint) ref = ref.parent
            if (ref) pick(ref.userData.hint)
          }}
        />
        <Line points={points} color={blue} lineWidth={3} depthTest={false} transparent opacity={0.76} />
        {[path.v0, path.v2].map((p, i) => (
          <mesh key={i} position={p} renderOrder={3}>
            <sphereGeometry args={[0.14, 16, 12]} />
            <meshBasicMaterial color={i ? teal : blue} transparent depthTest={false} />
          </mesh>
        ))}
        <mesh position={path.getPoint(amount)} renderOrder={4}>
          <boxGeometry args={[0.36, 0.38, 0.36]} />
          <meshBasicMaterial color={amber} transparent depthTest={false} />
        </mesh>
      </group>
      <ambientLight intensity={2.2} />
      <directionalLight position={[-4, 9, 8]} intensity={2.6} />
    </>
  )
}

export function Transfer({ from, to, amount }: { from: string; to: string; amount: number }) {
  const { j, e, r, t } = useWalkView()
  const [asset, set] = useState<T.Group | null>(null)
  const [hint, pick] = useState('')
  useEffect(() => {
    if (webGL) serverAsset.then(set)
  }, [])
  if (!asset) return null
  return (
    <div className="dbg-hardware" onPointerDown={j.pause} onWheel={j.pause}>
      <Canvas
        orthographic
        camera={{ position: [3, 10, 17], near: 0.1, far: 220 }}
        dpr={[1, 1.5]}
        frameloop="demand"
      >
        <Hardware
          asset={asset}
          run={r}
          rank={t.rank}
          engine={e.state.engine}
          from={from}
          to={to}
          amount={amount}
          pick={pick}
        />
      </Canvas>
      <small>{hint || '拖动旋转 · 点部件查看名称'}</small>
    </div>
  )
}
