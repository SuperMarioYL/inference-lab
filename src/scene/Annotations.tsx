import { type RefObject } from 'react'
import * as T from 'three'
import type { Model, Note, V3 } from './model'
import type { Journey } from '../flow/useJourney'
import { progress } from '../flow/access'

type Size = { width: number; height: number }
export function frameFor(
  { width: w, height: h }: Size,
  model: Pick<Model, 'width' | 'height'>,
  visible: boolean,
  overlay: boolean,
) {
  if (!visible) return { mode: 'none', zoom: Math.min(w / model.width, h / model.height), width: 0, pad: 0 }
  // Narrow reading panes need space above and below the drawing.
  // In a wide viewport, reserve two side margins instead.
  const vertical = w < 680 ? h > 176 : h > 315 && (w < 752 || w / h < 1.33)
  const compact = vertical ? h < (w >= 510 ? 345 : 388) : h < 325 || w < 752
  const pad = Math.max(14, Math.min(67, w * 0.04))
  const width = vertical
    ? Math.min(281, (w - 2 * pad - Math.min(72, w * 0.073)) / 2)
    : Math.min(294, w * 0.178)
  const side = vertical ? pad : pad + width + Math.min(48, w * 0.035)
  const fullBand = w >= 510 && h < 460 ? 102 : Math.min(166, Math.max(142, h * 0.225))
  const band = vertical ? (compact ? Math.min(47, h * 0.2) : fullBand) : Math.min(24, h * 0.04)
  // Diagrams occupy a 12 × 6 plane inside a padded camera frame.
  // When labels supply the margins, fit the actual plane instead.
  const margin = overlay ? 0.86 : 1
  const zoom = Math.min((w - 2 * side) / (model.width * margin), (h - 2 * band) / (model.height * margin))
  const layout = vertical ? 'ends' : 'sides'
  return { mode: compact ? layout + ' small' : layout, zoom: Math.max(1, zoom), width, pad }
}
type Frame = ReturnType<typeof frameFor>
type XY = { x: number; y: number }
function leader(a: XY, b: XY, note: Note, vertical: boolean) {
  const top = note.dock[0] === 'n',
    left = note.dock[1] === 'w'
  const edge = note.edge ?? (vertical ? (top ? 'top' : 'bottom') : left ? 'left' : 'right')
  const dx = edge === 'left' ? -1 : edge === 'right' ? 1 : 0
  const dy = edge === 'top' ? -1 : edge === 'bottom' ? 1 : 0
  const reach = Math.abs(dx ? b.x - a.x : b.y - a.y)
  const clearance = vertical ? dx : dy
  const last = Math.min(28, Math.max(clearance ? 18 : 0, reach * 0.39))
  const end = { x: b.x + last * dx, y: b.y + last * dy }
  const sx = left ? 1 : -1,
    sy = top ? 1 : -1
  if (vertical) {
    const turn = a.y + sy * Math.min(24, Math.abs(end.y - a.y) * 0.45)
    if (dx) {
      const bend = turn + (end.y - turn) * 0.44
      return `M${a.x} ${a.y} V${turn} L${end.x} ${bend} V${b.y} H${b.x}`
    }
    return `M${a.x} ${a.y} V${turn} L${end.x} ${end.y} L${b.x} ${b.y}`
  }
  const turn = a.x + sx * Math.min(32, Math.abs(end.x - a.x) * 0.38)
  if (dy) {
    // Follow the outside of the plot before descending to a column.
    const rail = top ? Math.min(end.y, a.y) : Math.max(end.y, a.y)
    const bend = turn + Math.sign(end.x - turn) * Math.min(24, Math.abs(end.x - turn) * 0.32)
    return `M${a.x} ${a.y} H${turn} L${bend} ${rail} H${b.x} V${b.y}`
  }
  return `M${a.x} ${a.y} H${turn} L${end.x} ${end.y} L${b.x} ${b.y}`
}

/** Text is typeset by the browser. Reproject the endpoints after the
 * orbit and any camera animation, without a React state update per frame. */
export function placeNotes(
  root: HTMLDivElement,
  model: Model,
  projection: T.Matrix4,
  size: Size,
  frame: Frame,
) {
  // React DOM and the Fiber renderer commit independently. A canvas
  // finishing the previous frame must never address the new text nodes.
  if (root.dataset.model !== String(model.root.id)) return
  const { width: w, height: h } = size
  const vertical = frame.mode.startsWith('ends')
  const box = root.firstElementChild as SVGSVGElement
  const p = new T.Vector3()
  const project = (point: V3) => {
    p.set(...point).applyMatrix4(projection)
    return { x: (p.x + 1) * w * 0.5, y: (1 - p.y) * h * 0.5 }
  }
  const heights = model.notes.map((_, i) => (root.children[i + 1] as HTMLElement).offsetHeight)
  const rowHeight = { n: 0, s: 0 }
  model.notes.forEach((note, i) => {
    const edge = note.dock.startsWith('n') ? 'n' : 's'
    rowHeight[edge] = Math.max(rowHeight[edge], heights[i])
  })
  const center = w / 2
  const spread = Math.min(
    w / 2 - frame.pad - frame.width * 0.5,
    Math.max(frame.width * 0.56, frame.zoom * model.width * 0.415 + frame.width * 0.62),
  )
  const distance =
    frame.mode === 'sides small'
      ? h * 0.37
      : Math.min(h * 0.295, Math.max(h * 0.213, frame.zoom * model.height * 0.343))
  const free = h * 0.5 - model.height * frame.zoom * 0.43
  const band = Math.min(h * 0.064, Math.max(5, (free - Math.max(...heights)) * 0.45))
  for (const [idx, note] of model.notes.entries()) {
    const button = root.children[idx + 1] as HTMLElement
    const group = box.children[idx] as SVGGElement
    const top = note.dock[0] === 'n',
      left = note.dock[1] === 'w'
    const textHeight = heights[idx]
    const x = vertical
      ? left
        ? frame.pad
        : w - frame.width - frame.pad
      : center + (left ? -1 : 1) * spread - frame.width * 0.5
    const height = top ? rowHeight.n : rowHeight.s
    const y = vertical
      ? top
        ? band
        : h - band - height
      : Math.min(h - height - 4, Math.max(4, h * 0.5 + (top ? -1 : 1) * distance - height * 0.5))
    const from = vertical
      ? { x: x + frame.width * (left ? 0.29 : 0.71), y: top ? y + textHeight + 6 : y - 6 }
      : { x: left ? x + frame.width + 10 : x - 10, y: y + Math.min(textHeight * 0.5, 16) }
    const to = project(note.point)
    const onScreen = to.x > 1 && to.x < w - 1 && to.y > 1 && to.y < h - 1
    button.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`
    button.style.visibility = onScreen ? 'visible' : 'hidden'
    group.style.visibility = onScreen ? 'visible' : 'hidden'
    if (!onScreen) continue
    const path = note.via
      ? leader(from, project(note.via), note, vertical) + ` L${to.x} ${to.y}`
      : leader(from, to, note, vertical)
    group.children[0].setAttribute('d', path)
    group.children[1].setAttribute('cx', String(to.x))
    group.children[1].setAttribute('cy', String(to.y))
  }
}

function taskProgress(j: Journey, id: number) {
  const t = j.trace.tasks[id]
  const route = t.source + ' → ' + t.target
  if (j.time < t.start) return route + ' · 待开始'
  if (j.time >= t.end) return route + ' · 已完成'
  return route + ' · ' + Math.floor(progress(t, j.time) * 100) + '%'
}

// In the derivation, a subscript is a sequence position. Page and block
// numbers stay upright so K134 cannot be confused with a page identifier.
function notation(text: string) {
  return text.split(/([QKV]\d+)/).map((part, i) =>
    i % 2 ? (
      <var key={i}>
        {part[0]}
        <sub>{part.slice(1)}</sub>
      </var>
    ) : (
      part
    ),
  )
}

export function Annotations({
  j,
  model,
  notesRef,
}: {
  j: Journey
  model: Model
  notesRef: RefObject<HTMLDivElement | null>
}) {
  function highlight(i: number, on: boolean) {
    notesRef.current?.firstElementChild?.children[i]?.classList.toggle('hot', on)
  }
  return (
    <div ref={notesRef} className="annotations" data-model={model.root.id} aria-label="图中注释">
      <svg aria-hidden="true" className="leaders">
        {model.notes.map((n) => (
          <g data-action={n.action} data-tone={n.tone} key={n.dock}>
            <path fill="none" />
            <circle r="3.6" />
          </g>
        ))}
      </svg>
      {model.notes.map((n, i) => (
        <button
          type="button"
          key={n.dock}
          className="annotation"
          data-dock={n.dock}
          data-tone={n.tone}
          data-object={n.action}
          onPointerEnter={() => highlight(i, true)}
          onPointerLeave={() => highlight(i, false)}
          onFocus={() => highlight(i, true)}
          onBlur={() => highlight(i, false)}
          onClick={() => j.pick(n.action)}
        >
          <strong>{notation(n.title)}</strong>
          <span>{notation(n.body)}</span>
          {n.task !== undefined ? <code>{taskProgress(j, n.task)}</code> : n.value && <code>{n.value}</code>}
        </button>
      ))}
    </div>
  )
}
