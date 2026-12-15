import * as T from 'three'
import { isMoe } from '../flow/scenario'
import { trackedPositions } from '../flow/trace'
import type { Selection } from './selection'
import { amber, batch, blue, cyan, engrave, group, ice, ink, link, steel, v } from './geometry'

/** A single local coordinate system per stratum. Lens changes only spread
 * the selected bank; they never reorder the depth axis of the model. */
export function transformer(s: Selection, light: boolean) {
  const root = new T.Group()
  const { target: t, trace: r, event: e } = s
  const c = r.scenario,
    p = r.plan
  const inputCount = trackedPositions(r, e)
  const selected = t.token
  const first = Math.max(0, Math.min(s.inputCenter - 10, inputCount - 20))
  const size = Math.min(20, inputCount)
  const media = c.media
  const stack = batch(root, p.layers * 11 + 210, 'tile')
  const strips = batch(root, 450, 'satin')
  const spine = batch(root, 360, 'plain')
  const ivory = light ? '#f2f6fa' : '#c8dbee'
  const accent = light ? '#1986b5' : '#48b0db'
  const hot = !!e.work
  const token = v()
  const embed = v(-4.38, 0.16, 0)
  for (let i = 0; i < size; i++) {
    const id = i + first,
      x = -5.72 + (i % 4) * 0.201,
      z = (Math.floor(i / 4) - 2) * 0.388
    const active = id === selected
    const h = active ? 1.02 : 0.38 + (r.tokens[id] % 7) * 0.044
    strips.add(
      x,
      h * 0.5 - 0.34,
      z,
      0.164,
      h,
      0.33,
      active ? amber : ice,
      'token:' + id,
      `#${id + 1} · ID ${r.tokens[id]}`,
    )
    if (active) token.set(x, h - 0.33, z)
  }
  if (media) {
    for (let i = 0; i < 16; i++)
      stack.add(
        -5.74 + (i % 4) * 0.247,
        0.3 + Math.floor(i / 4) * 0.151,
        -1.25,
        0.233,
        0.145,
        0.033,
        i % 3 ? accent : ice,
        'media',
        '多模态输入 · Encoder',
      )
  }
  for (let k = 0; k < 5; k++)
    stack.add(
      -4.53 + 0.122 * k,
      0.05,
      0,
      0.065,
      1.06,
      1.72,
      k === 4 ? cyan : blue,
      'embed',
      'Embedding · 输入向量',
    )
  const core = group(root)
  const latent = p.parts[0].name === 'Latent'
  const moe = isMoe(c.model)
  const routes = moe ? r.model.forward(t.query,t.layer).experts.map(expert=>expert.id) : []
  const depth = 3.66
  const stride = depth / Math.max(1, p.layers)
  const thick = Math.min(stride * 0.65, 0.177)
  const span = (id: number) => (id - (p.layers - 1) * 0.5) * stride
  const chosen = span(t.layer)
  const active = v(-0.15, 0.66, chosen)
  const attention = v(-0.18, 0.4, chosen)
  const selectedSheet = group(core, 0, 0, chosen)
  const sheet = batch(selectedSheet, 72, 'tile')
  const marks = batch(selectedSheet, 30, 'plain')
  const ids = ['norm', 'qkv', 'rope', 'attention', 'ffn', 'residual']
  const names = ['RMSNorm', 'QKV', 'RoPE', 'Attention', moe ? 'MoE' : 'FFN', 'Residual']
  const positions = [-3.12, -2.12, -1.17, 0.04, 2.07, 3.32]
  for (let id = 0; id < p.layers; id++) {
    const g = p.groups.find((x) => x.layers.includes(id))!
    const action = 'layer:' + id
    const label = `L${id} · G${g.id} · ${g.kind}`
    const color = g.kind === 'SWA' ? cyan : g.kind === 'FA' ? (id % 4 === 0 ? accent : blue) : '#9577b9'
    if (id === t.layer) continue
    const z = span(id)
    stack.add(-3.12, -0.06, z, 0.37, 0.68, thick, steel, action, label)
    for (let n = 0; n < 3; n++)
      stack.add(
        -2.58 + n * 0.333,
        -0.035,
        z,
        0.265,
        0.91,
        thick,
        n === 0 ? ice : n === 1 ? blue : cyan,
        action,
        label,
      )
    stack.add(-1.17, -0.11, z, 0.433, 0.49, thick, ice, action, label)
    stack.add(0.04, 0.007, z, 1.621, 0.97, thick, color, action, label)
    stack.add(1.66, 0.098, z, 0.98, 1.22, thick, id % 4 === 0 ? ice : steel, action, label)
    stack.add(2.69, 0.098, z, 0.96, 1.22, thick, moe ? cyan : blue, action, label)
    stack.add(3.49, -0.09, z, 0.29, 0.63, thick, ice, action, label)
    spine.add(0, -0.535, z, 7.12, 0.026, 0.025, steel)
  }
  const heads = p.heads
  sheet.add(-3.12, 0.05, 0, 0.4, 0.71, 0.177, ice, 'norm', 'RMSNorm')
  for (let n = 0; n < 3; n++)
    sheet.add(
      -2.58 + n * 0.333,
      0.06,
      0,
      0.285,
      1.11,
      0.159,
      [amber, '#61a9d9', cyan][n],
      'qkv',
      '投影 · ' + ['Q', 'K', 'V'][n],
    )
  sheet.add(-1.17, 0.03, 0, 0.45, 0.735, 0.18, cyan, 'rope', 'RoPE · 位置旋转')
  for (let h = 0; h < heads; h++) {
    const x = 0.04 + ((h + 0.5) / heads - 0.5) * 1.759
    const tint = h === t.head ? amber : accent
    const name = latent ? '压缩表示' : `H${h} · 本地 KV 头`
    sheet.add(x, 0.116, 0, 1.61 / heads, 1.02, 0.215, tint, 'head:' + h, name)
    marks.add(x, -0.47, 0, 1.61 / heads, 0.024, 0.255, h === t.head ? amber : steel)
  }
  if (latent)
    for (let i = 1; i < p.parts.length; i++) {
      sheet.add(
        0.075,
        0.616 + i * 0.123,
        0,
        1.61,
        0.087,
        0.15,
        i === 1 ? cyan : ice,
        'part:' + i,
        p.parts[i].name,
      )
    }
  if (moe) {
    for (let i = 0; i < 8; i++) {
      sheet.add(
        1.23 + i * 0.267,
        0.12,
        0,
        0.212,
        routes.includes(i) ? 1.46 : 0.892,
        0.178,
        routes.includes(i) ? amber : steel,
        'moe',
        `专家 ${i} · 路由示例`,
      )
    }
  } else {
    for (let n = 0; n < 2; n++)
      sheet.add(
        1.681 + n * 1.035,
        0.15,
        0,
        0.948,
        1.321,
        0.171,
        n === 0 ? ice : blue,
        'ffn',
        'FFN · 门控与投影',
      )
  }
  sheet.add(3.5, 0.01, 0, 0.276, 0.762, 0.161, amber, 'residual', '合并残差')
  // Skip connections bend around the active operands. They do not describe I/O.
  for (const [x0, x1, y] of [
    [-3.76, 0.979, -0.69],
    [0.979, 3.481, -0.77],
  ]) {
    link(
      selectedSheet,
      [
        v(x0, 0.05, 0),
        v(x0 + 0.05, y + 0.11, 0.013),
        v(x0 + 0.44, y, 0.04),
        v(x1 - 0.29, y, 0.04),
        v(x1, y + 0.1, 0),
        v(x1, 0, 0),
      ],
      amber,
      0.022,
    )
  }
  const texts = group(selectedSheet)
  for (let i = 0; i < names.length; i++) {
    const label = engrave(
      texts,
      names[i],
      positions[i],
      1.018,
      0.106,
      i === 3 ? 1.48 : 0.9,
      0.223,
      light ? '#213549' : '#ebf6ff',
    )
    label.userData.action = ids[i]
  }
  const output = v(4.36, 0.477, 0)
  const winner = v(),
    generated = v(),
    weight = v()
  for (let i = 0; i < 4; i++)
    stack.add(
      4.028 + i * 0.133,
      0.026,
      0,
      0.092,
      1.063,
      1.66,
      i === 0 ? blue : ice,
      'logits',
      'LM Head · 输出投影',
    )
  const sampleIndex = e.kind === 'sample' ? 0 : e.state.generated.length - 1
  const scores = r.readouts[sampleIndex]
  for (let i = 0; i < 16; i++) {
    const o = scores?.candidates[i]
    const h = o?.probability !== undefined ? 0.06 + Math.min(1.8, o.probability * 4) : 0.074
    const x = 4.88 + (i % 8) * 0.144,
      z = Math.floor(i / 8) * 0.28
    if (o && o.id === scores.id) winner.set(x, h - 0.27, z)
    strips.add(
      x,
      h / 2 - 0.27,
      z,
      0.101,
      h,
      0.203,
      o && o.id === scores.id ? amber : steel,
      'logits',
      o ? `候选 ${o.id} · ${(100 * o.probability).toFixed(2)}%` : '尚未采样',
    )
  }
  if (e.verification || e.state.generated.length) {
    const count = e.verification?.proposed ?? Math.min(12, e.state.generated.length)
    generated.set(4.88 + (count - 1) * 0.132, 0.565, 0.781)
    for (let i = 0; i < count; i++)
      strips.add(
        4.88 + i * 0.132,
        0.18,
        0.781,
        0.098,
        0.77,
        0.224,
        e.verification && i >= e.verification.accepted ? '#ca5764' : cyan,
        'logits',
        e.verification
          ? `候选 ${i + 1} · ${i < e.verification.accepted ? '接受' : '丢弃'}`
          : `生成 ID ${e.state.generated[i]}`,
      )
  }
  for (const [l, h] of [
    [-5.2, -4.6],
    [-3.97, -3.41],
    [3.59, 4.08],
    [4.422, 5.07],
  ]) {
    for (let i = 0; i < 6; i++)
      spine.add((l + h) * 0.5, -0.154, (i - 2.5) * 0.151, h - l, 0.015, 0.013, hot ? amber : steel)
  }
  const path = link(
    root,
    [token, v(-4.93, 0.641, 0.46), v(-4.405, 0.624, 0.58), v(-3.6, 0.55, chosen)],
    amber,
    0.019,
  )
  path.userData.action = 'track'
  const groupID = p.groups[t.group].kind
  const front = engrave(
    root,
    `L${t.layer}   ${groupID}`,
    -0.044,
    -0.575,
    1.952,
    1.43,
    0.23,
    light ? ink : ivory,
  )
  front.userData.action = 'layer:' + t.layer
  const curtain = group(root)
  // One complete query row, sampled in bins when a long request is zoomed out.
  if (s.row) {
    const width = s.row.weights.length,
      bins = Math.min(192, width)
    const bars = batch(curtain, bins, 'plain')
    const peak = Math.max(...s.row.weights, 0.000001)
    const weights = s.row.weights
    for (let b = 0; b < bins; b++) {
      const from = Math.floor((b * width) / bins),
        to = Math.floor(((b + 1) * width) / bins)
      const selected = t.token >= from && t.token < to
      let id = selected ? t.token : from
      if (!selected) for (let k = from; k < to; k++) if (weights[k] > weights[id]) id = k
      const h = 0.013 + (0.91 * weights[id]) / peak
      const x = ((b + 0.5 - bins * 0.5) * 6.8) / bins
      if (selected) weight.set(x, h - 0.24, 2.39)
      bars.add(
        x,
        h / 2 - 0.24,
        2.39,
        5.84 / bins,
        h,
        0.079,
        selected ? amber : accent,
        'key:' + id,
        `#${id + 1} · α = ${weights[id].toFixed(7)}`,
      )
    }
  }
  const weightTop = weight.y
  function expand(u: number, math: number) {
    selectedSheet.position.y = 0.2 + u * 0.92
    selectedSheet.position.z = chosen + (2.067 - chosen) * u
    active.set(-0.15, selectedSheet.position.y + 0.498, selectedSheet.position.z)
    attention.copy(active)
    texts.visible = u > 0.81 && math < 0.3
    front.visible = u < 0.3
    curtain.visible = math > 0.03
    curtain.position.y = math * 0.16 - 0.272
    curtain.scale.y = Math.max(0.01, math)
    weight.y = curtain.position.y + weightTop * curtain.scale.y
  }
  return { root, token, embed, active, attention, output, winner, generated, weight, expand }
}

export function execution(s: Selection, light: boolean) {
  const root = new T.Group()
  const { trace: r, event: e } = s,
    state = e.state
  const train = batch(root, 288, 'satin')
  const rows = batch(root, 484, 'plain')
  const tiles = batch(root, 156, 'tile')
  const tint = light ? steel : ice
  const schedule = v(-2.23, 0.286, 0.51),
    runner = v(1.35, 0.21, 0),
    connector = v(3.64, 0.38, 0)
  const packets = 1 + state.others.length
  const n = Math.max(2, packets)
  for (let i = 0; i < n; i++) {
    const id = i > 0 ? state.others[i - 1]?.id : 17
    if (id === undefined) continue
    const z = ((i + 0.5) / n - 0.5) * 2.29
    const job = state.others[i - 1]
    const amount = i === 0 ? state.scheduled : job.used
    const rejected = e.evicted?.includes(id)
    const color = rejected ? '#ce5757' : i === 0 ? amber : amount ? cyan : tint
    const title = `R${id} · ${i === 0 ? state.status : job.status} · 本轮 ${amount}`
    const max = Math.min(21, i === 0 ? r.input.length : job.prompt)
    for (let k = 0; k < max; k++) {
      const h = 0.168 + 0.057 * (k % 4)
      train.add(-5.7 + k * 0.08, 0.013, z, 0.057, h, Math.min(0.3, 1.65 / n), color, 'job:' + id, title)
    }
    rows.add(-4.91, -0.177, z, 1.875, 0.028, Math.min(0.312, 1.77 / n), ink, 'job:' + id, title)
    link(root, [v(-4.025, 0, z), v(-3.68, 0, z), v(-3.19, 0, z * 0.52), v(-2.83, 0, z * 0.46)], color, 0.011)
  }
  const slots = Math.min(32, r.scenario.budget)
  const meter = Math.round((state.used / r.scenario.budget) * slots)
  for (let i = 0; i < slots; i++) {
    const x = -2.93 + ((i + 0.5) * 1.82) / slots
    rows.add(
      x,
      0,
      0,
      1.37 / slots,
      i < meter ? 0.46 : 0.214,
      1.16,
      i < meter ? cyan : tint,
      'scheduler',
      `调度预算 · ${state.used} / ${r.scenario.budget}`,
    )
  }
  for (let i = 0; i < 5; i++)
    tiles.add(
      -0.705 + 0.14 * i,
      0,
      0.04,
      0.081,
      0.58,
      1.14,
      i === 2 ? amber : blue,
      'manager',
      'KV Cache Manager · 页分配',
    )
  const ranks = Math.min(r.plan.rankCount, 16)
  for (let i = 0; i < ranks; i++) {
    const z = (i - (ranks - 1) * 0.5) * Math.min(0.72, 2.32 / ranks)
    for (let k = 0; k < 9; k++) {
      tiles.add(
        0.387 + k * 0.222,
        0.019,
        z,
        0.179,
        0.425,
        Math.min(0.35, 1.89 / ranks),
        k < Math.ceil((state.scheduled / r.scenario.chunk) * 9) ? amber : i === s.target.rank ? blue : tint,
        'runner:' + i,
        `Runner · Rank ${i}`,
      )
    }
  }
  if (r.scenario.strategy !== 'Off' || r.scenario.deployment === 'pd' || r.scenario.deployment === 'epd') {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 5; j++)
        train.add(
          3.26 + i * 0.927,
          j * 0.082 - 0.192,
          0,
          0.712,
          0.065,
          1.25,
          i === 0 && state.transferring.length ? amber : i === 1 ? cyan : steel,
          i === 0 ? 'connector' : 'store',
          i === 0 ? r.plan.connector + ' · 元数据' : i === 1 ? 'Cache · 主机槽' : r.scenario.backend,
        )
    }
  }
  for (const [x0, x1] of [
    [-2.92, 0.27],
    [0.18, 3.24],
    [2.38, 5.42],
  ]) {
    if (r.scenario.strategy === 'Off' && x1 > 4) continue
    for (const z of [-0.215, 0.215])
      link(root, [v(x0, 0.022, z), v(x1, 0.022, z)], light ? '#5b80a3' : '#86b1dc', 0.013, true)
  }
  return { root, schedule, runner, connector, queue: v(-5.07, 0.19, -0.115) }
}
