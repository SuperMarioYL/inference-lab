import * as T from 'three'
import { progress, spanName } from '../flow/access'
import type { Shot } from '../flow/useFollow'
import type { Journey } from '../flow/useJourney'
import { type RefObject } from 'react'
import type { Assembly } from './closeup'

type Anchor =
  | 'reader'
  | 'destination'
  | 'origin'
  | 'peer'
  | 'key'
  | 'value'
  | 'K'
  | 'V'
  | 'Q'
  | 'product'
  | 'alpha'
  | 'result'
  | 'signal'
type Tag = {
  anchor: Anchor
  name: string
  detail: string
  tone?: 'key' | 'value'
  corner: 'nw' | 'ne' | 'sw' | 'se'
  part?: number
}
// Keep the first two labels attached to the same two strands even when
// changing scale. A new label never takes over a previous point's identity.
function waitNeighbor(p: Shot['plan'], block: number | undefined) {
  return p.neighbors.some((pg) => pg.block === block)
}
function tagsFor({ plan: p, frame: f }: Shot) {
  const { u } = f,
    t = p.target,
    row = p.row
  if (u < 3.51 || !row) {
    const state =
      u < 0
        ? '后端 → DRAM'
        : f.status === 'invalid'
          ? '回执无效'
          : f.acknowledged
            ? '已确认可读'
            : f.status === 'waiting'
              ? '已拷入 · 未确认'
              : u < 0.13
                ? '主机内存'
                : `${Math.floor(f.load * 100)}% · H2D`
    const tags: Tag[] = [
      { anchor: 'key', name: `${p.block} · #${t.token + 1}`, detail: state, tone: 'key', corner: 'nw' },
    ]
    if (u >= 0)
      tags.push({
        anchor: 'destination',
        name: p.page,
        detail: f.load < 1 ? 'HBM · 已预留' : `Rank ${t.rank} · 第 ${p.binding.generation} 代`,
        corner: 'sw',
      })
    if (f.status === 'waiting' && f.leg && f.leg.block !== p.binding.block && waitNeighbor(p, f.leg.block)) {
      tags.push({
        anchor: 'peer',
        name: 'B' + f.leg.block,
        detail: `${f.leg.kind === 'read' ? '后端读取' : '拷入显存'} ${Math.floor(progress(f.leg, f.time) * 100)}%`,
        corner: 'se',
      })
    } else if (u > 0.62 && u < 1.43) {
      tags.push({ anchor: 'origin', name: 'DRAM', detail: '保留主机副本', corner: 'se' })
    }
    return tags
  }
  const k = Number(row.selectedKey[t.dim].toFixed(6)),
    v = Number(p.values[t.dim].toFixed(6))
  const coords = p.k.indices.join(',')
  let key: Tag, value: Tag
  if (u < 5.025) {
    const head = u >= 4.46
    key = {
      anchor: 'key',
      name: head ? `K[${coords}]` : `L${t.layer} · K`,
      detail: head ? `${p.key} · ${k}` : `${p.page} · 段 ${p.kg.segmentIndex}`,
      part: 0,
      corner: 'nw',
    }
    value = {
      anchor: 'value',
      name: head ? `V[${coords}]` : `L${t.layer} · V`,
      detail: head ? `${p.value} · ${v}` : `${p.page} · 段 ${p.vg.segmentIndex}`,
      part: 1,
      corner: 'se',
    }
  } else {
    key =
      u < 6.36
        ? { anchor: 'K', name: p.key, detail: `D${t.dim} = ${k}`, corner: 'nw', part: 0 }
        : u < 6.98
          ? {
              anchor: 'product',
              name: `${p.q} · ${p.key}`,
              detail: `点积 ${row.product.toFixed(6)}`,
              corner: 'nw',
            }
          : {
              anchor: 'alpha',
              name: `第 ${t.token + 1} 列`,
              detail: `α ≈ ${row.weight.toFixed(7)}`,
              corner: 'nw',
            }
    value = {
      anchor: 'V',
      corner: 'se',
      part: 1,
      name: u < 7.57 ? p.value : `α × ${v}`,
      detail: u < 7.57 ? `D${t.dim} = ${v}` : row.contributions[t.token].toFixed(7),
    }
  }
  key.tone = 'key'
  value.tone = 'value'
  const tags = [key, value]
  if (f.reading && f.event.id !== p.consumer?.id && u < 5) {
    tags.push({
      anchor: 'reader',
      name: `Q${spanName(f.reading.start, f.reading.end)}`,
      detail: p.trace.scenario.sparse < 100 ? '可见历史行' : f.event.work ? '正在读此行' : '已读此行',
      corner: 'ne',
    })
  }
  if (u > 5.5 && u < 6.355)
    tags.push({
      anchor: 'Q',
      name: p.q,
      detail: `D${t.dim} ≈ ${row.qPrime[t.dim].toFixed(4)}`,
      corner: 'ne',
    })
  if (u >= 7.57)
    tags.push(
      u < 7.925
        ? { anchor: 'signal', tone: 'value', name: '并入输出', detail: `通道 ${t.dim}`, corner: 'ne' }
        : {
            anchor: 'result',
            tone: 'value',
            name: `O[${t.dim}]`,
            detail: row.result.toFixed(7),
            corner: 'ne',
          },
    )
  return tags
}

function anchorPoint(world: Assembly, anchor: Anchor, out: T.Vector3, shot: Shot) {
  const s = world.store,
    c = world.compute!
  switch (anchor) {
    case 'origin':
      return s.host.localToWorld(out.set(0, 0.76, 0.36))
    case 'destination':
      return s.station.localToWorld(out.set(-0.37, 0.031, 0.475))
    case 'peer':
      return (
        s.neighbors.find((peer) => peer.op?.block === shot.frame.leg?.block)?.site ?? s.station
      ).localToWorld(out.set(0.03, 0.03, 0.48))
    case 'reader':
      return s.reader.getWorldPosition(out)
    case 'key':
      return s.k.bead.getWorldPosition(out)
    case 'value':
      return s.v.bead.getWorldPosition(out)
    case 'Q':
      return c.q.mark.getWorldPosition(out)
    case 'V':
      return c.v.mark.getWorldPosition(out)
    case 'K':
      return c.k.mark.getWorldPosition(out)
    case 'product':
      return c.products.mark.getWorldPosition(out)
    case 'alpha':
      return c.arc.marker.getWorldPosition(out)
    case 'signal':
      return c.bead.getWorldPosition(out)
    case 'result':
      return c.out.getWorldPosition(out)
  }
}

/** Tags are placed around their own projected objects, including at
 * intermediate times and during manual orbit. Never pin an offscreen point
 * to an unrelated visible object. */
export function positionTags(
  el: HTMLDivElement,
  world: Assembly,
  shot: Shot,
  camera: T.Camera,
  size: { width: number; height: number },
) {
  const { width: w, height: h } = size
  const column = el.closest('.stage-column')!
  // In the complete tour the heading and transport sit outside the canvas.
  const title = column.querySelector<HTMLElement>('.follow-title')
  const result = column.querySelector<HTMLElement>('.follow-result')
  const top = title ? title.offsetTop + title.offsetHeight + 8 : 10
  const floor = result ? Math.min(h, result.offsetTop - 7) : h - 10
  const taken: { x: number; y: number; width: number; height: number }[] = []
  const tags = tagsFor(shot)
  const pins = Array.from(el.querySelectorAll('button'))
  const point = new T.Vector3()
  const svg = el.firstElementChild!
  // Fiber and React DOM can commit on adjacent frames. Prepare the changing
  // text before measuring it, from exactly the snapshot used for these meshes.
  pins.forEach((pin, i) => {
    const tag = tags[i]
    const leader = svg.children[i] as SVGGElement
    if (!tag) {
      pin.hidden = true
      leader.style.visibility = 'hidden'
      return
    }
    if (pin.hidden) pin.hidden = false
    if (pin.dataset.anchor !== tag.anchor) pin.dataset.anchor = tag.anchor
    const tone = tag.tone ?? ''
    if (pin.dataset.tone !== tone) leader.dataset.tone = pin.dataset.tone = tone
    const part = String(tag.part ?? '')
    if (pin.dataset.part !== part) pin.dataset.part = part
    if (pin.firstElementChild!.textContent !== tag.name) pin.firstElementChild!.textContent = tag.name
    if (pin.lastElementChild!.textContent !== tag.detail) pin.lastElementChild!.textContent = tag.detail
  })
  const poses = tags.map((tag, i) => {
    const pin = pins[i]
    anchorPoint(world, tag.anchor, point, shot).project(camera)
    return {
      x: ((1 + point.x) * w) / 2,
      y: ((1 - point.y) * h) / 2,
      z: point.z,
      width: pin.offsetWidth,
      height: pin.offsetHeight,
    }
  })
  for (const [i, { x, y, z, width, height }] of poses.entries()) {
    const pin = pins[i]
    const g = svg.children[i] as SVGGElement
    const left = tags[i].corner[1] === 'w'
    const high = tags[i].corner[0] === 'n'
    const near = Math.min(w, h)
    const dx = Math.min(near * 0.17, 173),
      dy = Math.min(near * 0.126, 111)
    const pad = w < 500 ? 11 : 18
    let best: { x: number; y: number; width: number; height: number } | null = null,
      score = 1e9
    for (let k = 0; k < 4; k++) {
      const l = k & 1 ? !left : left,
        up = k & 2 ? !high : high
      const rawX = l ? x - dx - width : x + dx
      const rawY = up ? y - dy - height : y + dy
      const a = Math.max(pad, Math.min(w - width - pad, rawX))
      const b = Math.max(top, Math.min(floor - height, rawY))
      const intersects = (xx: number, yy: number, ww: number, hh: number) =>
        a + width + 6 > xx && a < xx + ww + 6 && b + height + 6 > yy && b < yy + hh + 6
      const penalty =
        k * 420 +
        Math.abs(rawX - a) +
        Math.abs(rawY - b) +
        (taken.some((box) => intersects(box.x, box.y, box.width, box.height)) ? 10000 : 0) +
        (poses.some((pt) => intersects(pt.x - 9, pt.y - 9, 18, 18)) ? 5000 : 0)
      if (penalty < score) {
        score = penalty
        best = { x: a, y: b, width, height }
      }
    }
    const show = x >= 3 && x <= w - 3 && y >= 3 && y <= h - 3 && z >= -1 && z <= 1 && score < 5000
    g.style.visibility = pin.style.visibility = show ? 'visible' : 'hidden'
    if (!show || !best) continue
    const { x: a, y: b } = best
    taken.push(best)
    pin.style.transform = `translate(${a.toFixed(1)}px,${b.toFixed(1)}px)`
    const endX = x < a ? a : x > a + width ? a + width : a + width / 2
    const endY = x < a || x > a + width ? b + height * 0.42 : y < b ? b : b + height
    const nick = Math.sign(endX - x) * Math.min(26, Math.abs(endX - x) * 0.31)
    g.children[0].setAttribute('d', `M${x} ${y} L${endX - nick} ${endY} H${endX}`)
    g.children[1].setAttribute('transform', `translate(${x},${y})`)
  }
}

const lanes = ['tracked', 'second', 'context']
export default function FollowTags({
  j,
  overlay,
}: {
  j: Journey
  overlay: RefObject<HTMLDivElement | null>
}) {
  const next = j.touring && j.view.tour?.practice ? j.tour.stops[j.sample.index + 1] : null
  return (
    <div className="travel-tags" ref={overlay} aria-label="跟随数据的图注">
      <svg aria-hidden="true">
        {lanes.map((lane) => (
          <g key={lane}>
            <path fill="none" />
            <g>
              <circle r="6.3" />
              <circle r="2.6" />
            </g>
          </g>
        ))}
      </svg>
      {lanes.map((lane) => (
        <button
          key={lane}
          data-lane={lane}
          data-next={lane === 'tracked' ? next?.action : undefined}
          onClick={(e) => {
            if (next && lane === 'tracked') {
              j.tourStep(1)
              return
            }
            const part = e.currentTarget.dataset.part
            if (j.touring) {
              j.inspectTour(part ? 'tensor' : 'attention')
              if (part) j.select({ part: +part })
            } else j.inspectFollow(part ? Number(part) : undefined)
          }}
        >
          <b />
          <span />
        </button>
      ))}
    </div>
  )
}
