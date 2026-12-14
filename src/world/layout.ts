import * as T from 'three'
import { progress } from '../flow/access'
import { pageKey } from '../flow/resources'
import { trackedPositions } from '../flow/trace'
import type { Selection } from './selection'
import { amber, batch, blue, cyan, engrave, group, ice, ink, link, steel, v } from './geometry'

export function dataLayout(s: Selection, light: boolean) {
  const root = new T.Group()
  const { trace: r, event: e, target: t, info: i, preview } = s
  const { plan: p, scenario: c, prefix } = r
  const state = e.state
  const free = light ? '#b7c6d3' : '#3c5064'
  const count = trackedPositions(r, e)
  const blocks = Math.ceil(count / c.block)
  const base = Math.min(Math.max(0, blocks - 7), Math.max(0, i.block - 3))
  const tables = batch(root, 200, 'tile'),
    pages = batch(root, 120, 'satin')
  const lines = batch(root, 300, 'plain')
  const colors = { HBM: blue, DRAM: cyan, SSD: steel, compute: free }
  const lookup = preview || i.source !== '未查询'
  const logical = v(),
    physical = v(1.192, 0.11, 0),
    groupPin = v(-3.31, 0.25, 0.6)
  const groups = p.groups
  const firstGroup = Math.max(0, Math.min(t.group - 2, groups.length - 5))
  const shown = groups.slice(firstGroup, firstGroup + 5)
  const sep = Math.min(1.17, 2.12 / shown.length)
  for (const [index, g] of shown.entries()) {
    const z = (index - (shown.length - 1) / 2) * sep
    const selected = t.group === g.id
    const tint = g.kind === 'FA' ? blue : g.kind === 'SWA' ? cyan : steel
    if (selected) groupPin.set(-5.636, 0.27, z)
    for (let n = 0; n < Math.min(9, g.width); n++) {
      const col = n < g.layers.length ? tint : free
      tables.add(
        -5.615,
        (n - 2) * 0.072,
        z,
        0.757,
        0.049,
        sep * 0.803,
        col,
        'group:' + g.id,
        `G${g.id} · ${g.kind} · ${g.labels[n] ?? '对齐空位'}`,
      )
    }
    const nb = Math.min(7, blocks)
    for (let b = base; b < base + nb; b++) {
      const ref = state.pages.find((o) => o.block === b && o.group === g.id)
      const x = -4.729 + ((b - base + 0.5) * 3.576) / nb
      const hit = selected && b === i.block
      const top = hit ? 0.37 : 0.161
      const range = `B${b} · ${b * c.block + 1}–${Math.min((b + 1) * c.block, count)}`
      const color = hit ? amber : ref ? tint : lookup ? colors[prefix.sources[b] ?? 'compute'] : free
      tables.add(
        x,
        top / 2 - 0.108,
        z,
        3.31 / nb,
        top,
        sep * 0.79,
        color,
        `block:${b}:${g.id}`,
        range + (ref ? ` → P${ref.id}` : ' · 未映射'),
      )
      if (hit) logical.set(x, top - 0.097, z)
      if (shown.length <= 3) {
        const tag = engrave(root, `B${b}`, x, -0.189, z + sep * 0.423, 0.293, 0.167, light ? ink : ice, -0.26)
        tag.userData.action = `block:${b}:${g.id}`
      }
    }
  }

  const maxPages = Math.min(32, Math.max(1, p.pages))
  const offset = Math.max(0, Math.min(p.pages - maxPages, (i.ref?.id ?? 0) - 16))
  const cols = Math.min(8, maxPages)
  const rows = Math.ceil(maxPages / cols)
  const pageAt = new Map<number, T.Vector3>()
  const commits = batch(root, 32, 'plain')
  const indicators: {
    index: number
    pos: T.Vector3
    op: Selection['tasks']
    ready: boolean
    invalid: boolean
  }[] = []
  const matrix = new T.Object3D()
  const fill = new T.Color()
  const own = new Map([...state.pages, ...state.peerPages].map((page) => [page.id, page]))
  for (let n = 0; n < maxPages; n++) {
    const id = offset + n
    const page = own.get(id)
    const active = i.ref === page && !!page
    const x = -0.687 + (((n % cols) + 0.5) * 3.994) / cols
    const z = (Math.floor(n / cols) - (rows - 1) / 2) * Math.min(0.647, 2.36 / rows)
    const y = active ? 0.302 : page ? 0.11 : -0.055
    const color = state.invalid.includes(id)
      ? '#bc4348'
      : active
        ? amber
        : page?.owner === 17
          ? blue
          : page
            ? steel
            : id === 0
              ? ink
              : free
    const title = page
      ? `R${page.owner} · B${page.block} → ${pageKey(page, t.rank)}`
      : id === 0
        ? 'P0 · 保留空页'
        : `P${id} · 空闲`
    const action =
      page?.owner === 17 ? `block:${page.block}:${page.group}` : page ? 'job:' + page.owner : 'empty:' + id
    pages.add(x, y - 0.113, z, 3.617 / cols, 0.23, Math.min(0.564, 2.04 / rows), color, action, title)
    if (active) physical.set(x, y + 0.137, z)
    pageAt.set(id, v(x, y, z))
    if (page) {
      if (page.owner === 17) {
        const loading = s.local.filter((k) => k.kind === 'h2d' && k.block === page.block)
        const index = commits.add(x, y + 0.129, z, 1, 1, 1, blue, action, title)
        indicators.push({
          index,
          pos: v(x, y + 0.131, z),
          op: loading,
          ready: (page.block + 1) * c.block <= state.ready || (active && i.usable),
          invalid: state.invalid.includes(id),
        })
        if (active) {
          const hit = engrave(
            root,
            'P' + id,
            x,
            y + 0.155,
            z,
            Math.min(0.34, 3.15 / cols),
            0.186,
            '#ffffff',
            -Math.PI / 2,
          )
          hit.userData.action = action
        }
      }
      for (let k = 0; k < 3; k++)
        lines.add(
          x,
          y + 0.024 + k * 0.033,
          z,
          3.313 / cols,
          0.018,
          Math.min(0.522, 1.95 / rows),
          k === 2 ? color : ink,
          action,
          title,
        )
    }
  }
  if (i.ref)
    link(
      root,
      [logical, v(-1.013, 0.505, 0.213), v(physical.x - 0.354, 0.486, physical.z), physical],
      amber,
      0.017,
    )
  function updatePages(time: number) {
    for (const item of indicators) {
      const { index, pos, ready, op, invalid } = item
      const done = op.length ? op.reduce((sum, t) => sum + progress(t, time), 0) / op.length : 0
      const u = invalid || ready ? 1 : Math.max(0.05, done)
      const w = 3.24 / cols
      matrix.scale.set(w * u, 0.022, Math.min(0.53, 1.9 / rows))
      matrix.position.copy(pos)
      matrix.position.x -= w * (1 - u) * 0.5
      matrix.updateMatrix()
      commits.mesh.setMatrixAt(index, matrix.matrix)
      commits.mesh.setColorAt(index, fill.set(invalid ? '#d74138' : ready ? '#278b84' : amber))
    }
    commits.commit()
  }
  const slices = group(root, 4.85, 0, 0.025)
  const tips = p.parts.map(() => v())
  const layers = i.group.layers.filter(
    (id) => id >= i.stage * p.layersPerStage && id < (i.stage + 1) * p.layersPerStage,
  )
  const ordinal = layers.indexOf(t.layer)
  const many = layers.length
  const height = 0.857 / Math.max(1, many)
  const bank = batch(slices, Math.max(1, many) * p.parts.length + 12, 'tile')
  const chosen = group(slices)
  const strips = batch(chosen, p.parts.length * (p.heads + 2) + 22, 'tile')
  const cell = batch(chosen, 64, 'plain')
  const colors2 = [blue, '#259d99', '#8666a3']
  const parts = i.scalar ? p.parts : [{ name: i.group.kind, width: 1, dtype: '专用' }]
  const selectedY = ((ordinal + 0.5) / many - 0.5) * 0.857
  const pitch = 2.337 / parts.length
  for (const [id, part] of parts.entries()) {
    const x = (id - (parts.length - 1) / 2) * pitch
    const fill = colors2[id] ?? ice
    for (const [n, layer] of layers.entries()) {
      if (layer === t.layer) continue
      bank.add(
        x,
        (n - (many - 1) * 0.5) * height,
        0,
        pitch * 0.878,
        Math.min(0.074, height * 0.68),
        1.46,
        n % 3 === 0 ? ice : fill,
        `slice:${layer}:${id}`,
        `L${layer} · ${part.name}`,
      )
    }
    const heads = i.scalar ? p.heads : 1
    for (let h = 0; h < heads; h++) {
      const z = 0.77 - (1.54 * (h + 0.5)) / heads
      const on = h === t.head
      const key = `strand:${id}:${h}`
      strips.add(
        x,
        0,
        z,
        pitch * 0.925,
        0.073,
        1.437 / heads,
        on ? fill : steel,
        key,
        `L${t.layer} · ${part.name} · H${h}`,
      )
      if (!on) continue
      const hit = x + ((i.slot + 0.5) / c.block - 0.5) * pitch * 0.9
      cell.add(
        hit,
        0.055,
        z,
        Math.max(0.022, (pitch * 0.866) / c.block),
        0.036,
        1.425 / heads,
        amber,
        key,
        `${part.name}[${i.indices.join(', ')}]`,
      )
      const marker = tips[id]
      marker.set(hit, 0.068, z)
      const label = engrave(
        chosen,
        part.name,
        x,
        0.088,
        0.871,
        pitch * 0.556,
        0.145,
        light ? ink : ice,
        -Math.PI / 2,
      )
      label.userData.action = key
    }
  }
  const probe = group(chosen)
  if (i.bits !== null) {
    cell.add(0, 0.06, 1.08, 2.11, 0.036, 0.18, ink, 'bits', '查看 BF16 原始字节')
    for (let b = 0; b < 16; b++) {
      const set = (i.bits >> (15 - b)) & 1
      const x = (b - 7.5) * 0.116 + (b >= 8 ? 0.056 : -0.056)
      const bit = engrave(
        probe,
        String(set),
        x,
        0.087,
        1.08,
        0.09,
        0.134,
        b === 0 ? '#fd963a' : b < 9 ? '#a9dbff' : '#fff',
        -Math.PI / 2,
      )
      bit.userData.action = 'bits'
    }
  }
  const partTip = v(4.85, 0.46, 0.64)
  function expand(u: number) {
    chosen.position.set(0.24 * u, selectedY + u * (0.974 - selectedY), u * 0.525)
    chosen.scale.set(1 + u * 0.65, 1, 1 + u * 0.81)
    chosen.rotation.x = u * 0.471
    probe.visible = u > 0.65
    partTip.copy(tips[t.part]).applyQuaternion(chosen.quaternion).add(slices.position).add(chosen.position)
    if (u > 0.05) {
      chosen.updateMatrix()
      partTip.copy(tips[t.part]).applyMatrix4(chosen.matrix).add(slices.position)
    }
  }
  expand(0)
  if (i.ref) link(root, [physical, v(3.43, 0.33, 0), v(3.715, selectedY, 0)], blue, 0.011, true)
  return { root, logical, physical, groupPin, pageAt, partTip, expand, updatePages }
}
