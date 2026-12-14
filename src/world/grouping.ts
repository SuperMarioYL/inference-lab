import * as T from 'three'
import { batch, amber, blue, cyan, engrave, ice, ink, link, steel, v } from './geometry'
import type { Selection } from './selection'

/** A close-up in the data layer. Model order is on the left and the order
 * actually returned by the cache planner is on the right. In particular,
 * neither label order nor proximity on screen decides group membership. */
export function grouping(s: Selection, light: boolean) {
  const { trace: r, target: t, info: i, event: e } = s
  const root = new T.Group()
  const groups = r.plan.groups
  const total = r.plan.layers
  const rows = Math.min(7, total)
  const start = Math.max(0, Math.min(total - rows, t.layer - 3))
  const visible = groups.slice(Math.max(0, t.group - 2), t.group + 3)
  const chosen = groups[t.group]
  const matrix = batch(root, 128, 'tile')
  const ribbon = batch(root, 128, 'plain')
  const tone = light ? ink : ice
  const from = v(),
    to = v(),
    table = v()
  const note = (title: string, at: T.Vector3, w: number, action: string, color = tone, h = 0.41) => {
    const label = engrave(root, title, at.x, at.y, at.z, w, h, color, -Math.PI / 2)
    label.userData.action = action
    label.userData.hint = title
  }
  const source = (layer: number) => v(-4.47, 0.096, (layer - start - (rows - 1) / 2) * 0.931)
  const yPitch = 5.18 / Math.max(3, visible.length)
  for (let id = start; id < start + rows; id++) {
    const g = groups.find((o) => o.layers.includes(id))
    if (!g) continue
    const ordinal = g.layers.indexOf(id),
      name = g.labels[ordinal]
    const action = 'member:' + id
    const hit = id === t.layer
    const pos = source(id)
    const tint = hit ? amber : g.kind === 'FA' ? blue : cyan
    matrix.add(pos.x, 0, pos.z, 1.63, 0.274, 0.722, tint, action, name + ' · ' + g.kind)
    note(name, v(pos.x, 0.156, pos.z), 1.03, action, hit ? ink : '#ffffff')
    if (hit) from.copy(pos)
  }
  for (const [n, g] of visible.entries()) {
    const z = (n - (visible.length - 1) / 2) * yPitch
    const active = chosen === g
    const action = 'bucket:' + g.id
    const tint = g.kind === 'FA' ? blue : cyan
    const fillWidth = Math.max(0.38, 3.1 / Math.min(6, g.width))
    const columns = Math.min(6, g.width)
    const head = active ? Math.max(0, Math.min(g.width - columns, g.layers.indexOf(t.layer) - 3)) : 0
    note('G' + g.id, v(-1.5, 0.065, z), 0.66, action, active ? (light ? '#ab5909' : amber) : tone)
    for (let k = 0; k < columns; k++) {
      const id = g.layers[head + k]
      const hit = id === t.layer
      const x = -0.84 + (k + 0.5) * fillWidth
      const center = v(x, 0.105, z)
      const key = id !== undefined ? 'member:' + id : action
      if (id === undefined) {
        for (const side of [-1, 1]) {
          ribbon.add(x, 0.015, z + side * 0.43, fillWidth * 0.93, 0.035, 0.035, steel, action, '对齐空位')
          ribbon.add(x + side * fillWidth * 0.46, 0.015, z, 0.035, 0.035, 0.855, steel, action, '对齐空位')
        }
        note('—', v(x, 0.07, z), 0.41, key)
      } else {
        matrix.add(
          x,
          0.072,
          z,
          fillWidth * 0.937,
          0.246,
          0.884,
          hit ? amber : tint,
          key,
          g.labels[head + k] + ' · G' + g.id,
        )
        note(
          g.labels[head + k],
          v(x, 0.209, z),
          Math.min(0.95, fillWidth * 0.85),
          key,
          hit ? ink : '#ffffff',
          Math.min(0.465, fillWidth * 0.59),
        )
        if (hit) to.copy(center)
        if (id >= start && id < start + rows) {
          const src = source(id)
          const curve = link(
            root,
            [
              v(src.x + 0.825, 0.137, src.z),
              v(-2.925, 0.26, src.z),
              v(-1.94, 0.42, z - 0.44),
              v(x - 0.31, 0.37, z - 0.525),
              v(x, 0.21, z - 0.26),
            ],
            hit ? amber : tint,
            hit ? 0.034 : 0.014,
          )
          curve.userData.action = key
          curve.userData.hint = g.labels[head + k] + ' → G' + g.id
        }
      }
    }
    const first = Math.max(0, i.block - 2)
    const slots = Math.min(5, Math.ceil(r.input.length / r.scenario.block) - first)
    const left = 2.93
    for (let b = first; b < first + slots; b++) {
      const x = left + (b - first) * 0.554
      const ref = e.state.pages.find((page) => page.group === g.id && page.block === b)
      const highlighted = active && b === i.block
      ribbon.add(
        x,
        0.056,
        z,
        0.471,
        0.142,
        0.583,
        ref ? tint : light ? '#e0e7f0' : '#435164',
        `block:${b}:${g.id}`,
        `B${b} · ${ref ? 'P' + ref.id : '未分配'}`,
      )
      if (highlighted) {
        table.set(x, 0.156, z)
        ribbon.add(x, 0.144, z + 0.248, 0.485, 0.025, 0.071, amber, action, '选中位置')
      }
      note(
        ref ? 'P' + ref.id : '·',
        v(x, 0.149, z),
        0.388,
        `block:${b}:${g.id}`,
        ref ? '#ffffff' : tone,
        0.253,
      )
    }
  }
  return { root, from, to, table }
}
