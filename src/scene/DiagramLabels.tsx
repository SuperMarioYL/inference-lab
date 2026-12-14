import { memo, type RefObject } from 'react'
import type { Matrix4 } from 'three'
import type { Model } from './model'

// Typeset in ordinary font sizes, then project each label plane onto the
// analysis plane. Local +Y points up and SVG +Y points down.
const unit = 100
export const DiagramLabels = memo(function DiagramLabels({
  model,
  svg,
}: {
  model: Model
  svg: RefObject<SVGSVGElement | null>
}) {
  return (
    <svg className="diagram-labels" data-model={model.root.id} ref={svg} aria-hidden="true">
      {[...model.ticks].map(([depth, ticks]) => (
        <g data-depth={depth} key={depth}>
          {ticks.map(({ x, y, text, color, width, height }, i) => (
            <text
              key={i}
              x={x * unit}
              y={-y * unit}
              textLength={width * unit}
              lengthAdjust="spacingAndGlyphs"
              fontSize={height * unit * 0.806}
              fill={color}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {text}
            </text>
          ))}
        </g>
      ))}
    </svg>
  )
})

export function projectLabels(
  svg: SVGSVGElement,
  model: Model,
  projection: Matrix4,
  size: { width: number; height: number },
) {
  if (svg.dataset.model !== String(model.root.id)) return
  const m = projection.elements
  const w = size.width * 0.5,
    h = size.height * 0.5

  for (const group of svg.children) {
    const z = Number(group.getAttribute('data-depth'))
    // Perspective divide for each printed plane. SVG uses downward Y.
    const d = m[15] + m[11] * z
    const x0 = m[12] + m[8] * z,
      y0 = m[13] + m[9] * z
    const f = (row: number, div: number, shift: number) => (row - (div * shift) / d) / (unit * d)
    const plane = [
      w * f(m[0], m[3], x0),
      -h * f(m[1], m[3], y0),
      -w * f(m[4], m[7], x0),
      h * f(m[5], m[7], y0),
    ]
    const x = (1 + x0 / d) * w,
      y = (1 - y0 / d) * h
    group.setAttribute('transform', `matrix(${plane.join(' ')} ${x} ${y})`)
  }
  svg.style.visibility = 'visible'
}
