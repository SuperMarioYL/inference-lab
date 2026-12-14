import * as T from 'three'
import { bytes, fmt, seq } from '../atlas/address'
import { attentionRow, replayKeys } from '../flow/inspect'
import { spanName } from '../flow/access'
import { forwardFor, trackedPositions } from '../flow/trace'
import { headIndex } from '../flow/numerics'
import type { Journey } from '../flow/useJourney'
import { colors, label, line, windowAround } from './diagram'
import type { Model } from './model'

// Each diagram occupies the same local 12 × 6 plane in the persistent
// workstation. Vermilion follows the selected position across all scales.
export function entry(m: Model, j: Journey) {
  const { target: t, trace: r, info: i } = j
  const p = colors(j.light)
  const window = windowAround(r.input.length, t.token, 9)
  const step = Math.min(1.78, 11.1 / window.length)
  for (const [k, n] of window.entries()) {
    const x = (k - (window.length - 1) / 2) * step
    const hot = n === t.token
    const key = 'position:' + n
    label(m, key, x, 1.91, '#' + (n + 1), hot ? p.orange : p.sub, step * 0.94, 0.37)
    m.box(key, [x, 1.24, 0.05], [step * 0.91, 0.77, 0.07], hot ? p.orange : p.slab, 'flat')
    label(m, key, x, 1.24, '' + r.input[n], hot ? p.bed : p.ink, step * 0.85, 0.41)
  }
  const bs = windowAround(r.prefix.sources.length, i.block, 5)
  const gap = Math.min(3.16, 11.18 / bs.length)
  const pos = (n: number) => (bs.indexOf(n) - (bs.length - 1) / 2) * gap
  const chosen = pos(i.block)
  m.path(
    'history',
    [
      [(window.indexOf(t.token) - (window.length - 1) / 2) * step, 0.86, 0.11],
      [chosen, 0.28, 0.12],
      [chosen, -0.05, 0.11],
    ],
    p.orange,
    0.021,
    true,
  )
  for (const b of bs) {
    const id = 'block:' + b,
      x = pos(b)
    const end = Math.min(r.input.length, (b + 1) * r.scenario.block)
    const selected = b === i.block
    const tint = selected ? p.orange : p.dim
    m.box(id, [x, -0.63, 0.04], [gap * 0.94, 1.12, 0.08], p.slab, 'flat')
    m.box(id, [x, -0.084, 0.101], [gap * 0.94, 0.047, 0.02], tint, 'flat')
    label(m, id, x, -0.457, 'B' + b, selected ? p.orange : p.ink, gap * 0.9, 0.398)
    label(m, id, x, -0.914, spanName(b * r.scenario.block, end), p.sub, gap * 0.9, 0.335)
  }
  const tokenX = (window.indexOf(t.token) - (window.length - 1) / 2) * step
  const size = r.scenario.block
  const tail = bs.at(-1)!
  const used = Math.min(size, r.input.length - tail * size)
  const onRight = tokenX >= 0
  m.note({
    dock: onRight ? 'ne' : 'nw',
    point: [tokenX, 2.15, 0.1],
    edge: 'top',
    tone: 'selected',
    action: 'history',
    title: `第 ${t.token + 1} 个位置`,
    body: `序列从 1 编号，访问数组时用下标 ${t.token}。`,
  })
  if (window.length > 1)
    m.note({
      dock: onRight ? 'nw' : 'ne',
      point: [(onRight ? -1 : 1) * step * ((window.length - 1) / 2 + 0.37), 1.25, 0.1],
      edge: onRight ? 'left' : 'right',
      action: 'tokenizer',
      title: 'Token ID',
      body: '方格里是词表编号。相同的 ID 可以出现在不同位置。',
    })
  m.note({
    dock: 'sw',
    point: [chosen, -1.19, 0.06],
    edge: 'bottom',
    action: 'look:pool',
    tone: 'selected',
    title: `逻辑块 B${i.block}`,
    body: `每 ${size} 个位置分一块。余数 ${i.slot} 就是块内偏移。`,
    value: `${t.token} = ${i.block} × ${size} + ${i.slot}`,
  })
  if (tail !== i.block)
    m.note({
      dock: 'se',
      point: [pos(tail), -1.19, 0.05],
      edge: 'bottom',
      action: 'block:' + tail,
      title: used < size ? '不完整的尾块' : '整块',
      body:
        used < size
          ? `末块只占 ${used} 个位置，不能按完整块复用。`
          : `B${tail} 的 ${size} 个位置都已给出，可以构造块键。`,
    })
}

export function lookup(m: Model, j: Journey) {
  const { target: t, trace: r, info: i } = j,
    c = r.scenario,
    g = r.prefix,
    p = colors(j.light)
  const seen = windowAround(g.sources.length, i.block, 5)
  const dx = Math.min(3.01, 11.46 / seen.length)
  for (const [k, b] of seen.entries()) {
    const id = 'block:' + b,
      x = (k - (seen.length - 1) / 2) * dx
    const full = (b + 1) * c.block <= r.input.length,
      hot = i.block === b
    const key = full && replayKeys(r, { ...t, token: b * c.block })
    const source = g.sources[b]
    const tint = source === 'HBM' ? p.teal : source === 'compute' ? p.sub : p.blue
    const reason = !full
      ? '尾块'
      : source === 'compute'
        ? b * c.block > g.cut
          ? '边界外'
          : '未命中'
        : source === 'HBM'
          ? '本地 APC'
          : source === 'DRAM'
            ? '主机命中'
            : '后端命中'
    label(m, id, x, 1.966, 'B' + b, hot ? p.orange : p.ink, dx * 0.92, 0.44)
    label(
      m,
      id,
      x,
      1.522,
      spanName(b * c.block, Math.min(r.input.length, (b + 1) * c.block)),
      p.sub,
      dx * 0.87,
      0.315,
    )
    if (k && full) {
      line(m, 'kv-16', x - dx * 0.63, 0.833, x - dx * 0.392, 0.833, hot ? p.orange : p.dim, hot)
      label(m, 'kv-16', x - dx * 0.5, 1.064, '→', p.sub, 0.44, 0.34)
    }
    m.box(id, [x, 0.84, 0.041], [dx * 0.755, 0.584, 0.08], hot ? p.orange : p.slab, 'flat')
    label(
      m,
      'kv-16',
      x,
      0.84,
      key ? key.request.slice(0, 7) : full ? 'H' + b : '∅',
      hot ? p.bed : p.sub,
      dx * 0.67,
      0.325,
    )
    m.path(
      id,
      [
        [x, 0.514, 0.14],
        [x, -0.253, 0.14],
      ],
      tint,
      0.018,
      false,
      !full,
    )
    m.box(id, [x, -0.852, 0.044], [dx * 0.916, 1.136, 0.083], p.slab, 'flat')
    m.box(id, [x, -0.314, 0.11], [dx * 0.916, 0.058, 0.019], tint, 'flat')
    label(
      m,
      id,
      x,
      -0.659,
      source === 'compute'
        ? full
          ? 'MISS'
          : (r.input.length % c.block) + '/' + c.block
        : source === 'SSD'
          ? c.backend
          : source,
      tint,
      dx * 0.86,
      0.43,
    )
    label(m, id, x, -1.131, reason, p.sub, dx * 0.88, 0.319)
  }
  const pos = (b: number) => (seen.indexOf(b) - (seen.length - 1) / 2) * dx
  const last = seen.at(-1)!,
    first = seen[0]
  const tail = (last + 1) * c.block > r.input.length
  const active = seen.filter((b) => (b + 1) * c.block <= r.input.length)
  const selected = active.includes(i.block) ? i.block : active.at(-1)
  if (selected !== undefined)
    m.note({
      dock: 'nw',
      point: [pos(selected), 2.26, 0.12],
      edge: 'top',
      action: 'kv-16',
      tone: 'selected',
      title: `B${selected} 的块键`,
      body: selected
        ? `把父块 B${selected - 1} 的键和本块的 ID 一起哈希。改动前缀会改变后续键。`
        : '第一块从种子和本块的 ID 算出起始键。',
    })
  if (tail)
    m.note({
      dock: 'ne',
      point: [pos(last) + 0.46, 0.95, 0.11],
      edge: 'right',
      action: 'boundary',
      title: '空键 ∅',
      body: `B${last} 只有 ${r.input.length % c.block} 个位置。尾块不参加整块查找。`,
    })
  if (g.sources[first] === 'HBM')
    m.note({
      dock: 'sw',
      point: [pos(first), -1.43, 0.085],
      edge: 'bottom',
      action: 'apc',
      title: '本地前缀缓存',
      body: `前 ${g.local} 个位置的 KV 还留在显存里，可以直接读。`,
    })
  const external = seen.filter((b) => g.sources[b] === 'DRAM' || g.sources[b] === 'SSD')
  if (external.length) {
    const b = external.includes(i.block) ? i.block : external.at(-1)!
    const source = g.sources[b] === 'DRAM' ? '主机内存' : c.backend
    m.note({
      dock: 'se',
      point: [pos(b), -1.426, 0.085],
      edge: 'bottom',
      action: 'lookup',
      tone: 'flow',
      title: `B${b} 外部命中`,
      body: `${source} 已有这块 KV。Worker 加载并确认有效后才能读。`,
    })
  } else if (active.length) {
    const miss = active.find((b) => g.sources[b] === 'compute')
    if (miss !== undefined)
      m.note({
        dock: 'se',
        point: [pos(miss), -1.42, 0.085],
        edge: 'bottom',
        action: 'hash',
        title: '停止复用',
        body: `B${miss} 无法接上已确认的前缀，从这里开始计算。`,
      })
  }
}

export function dispatch(m: Model, j: Journey) {
  const { target: t, info: i, trace: r, event: e } = j
  const p = colors(j.light),
    c = r.scenario
  const pending = e.state.transferring
  const rows = windowAround(pending.length, Math.max(0, pending.indexOf(i.block)), 3).map((k) => pending[k])
  for (const [k, tag] of ['调度侧块键', 'Rank ' + t.rank + ' 存储键', '目标页号'].entries())
    label(m, 'kv-16', (k - 1) * 4.21, 1.84, tag, p.sub, 3.16, 0.374)
  const rowY = (k: number) => 0.285 - (k - (rows.length - 1) / 2) * 0.983
  for (const [k, b] of rows.entries()) {
    const id = 'block:' + b
    const keys = replayKeys(r, { ...t, token: b * c.block })
    const page = e.state.pages.find((pg) => pg.group === t.group && pg.block === b)
    const y = rowY(k)
    const tint = b === i.block ? p.orange : p.blue
    for (const [n, name] of [
      `B${b}  ${keys ? keys.request.slice(0, 7) : '键'}`,
      keys ? keys.rank.slice(0, 11) : '按 Rank 派发',
      page ? 'P' + page.id : '本组无映射',
    ].entries()) {
      const x = (n - 1) * 4.21
      const action = n === 2 && page ? 'page:' + b + ':' + t.group : id
      m.box(action, [x, y, 0.03], [3.015, 0.73, 0.132], p.slab, 'flat')
      label(m, action, x, y, name, tint, 2.78, 0.411, 0.13)
      if (n < 2) line(m, id, x + 1.54, y, x + 2.65, y, tint, true)
    }
  }
  const ranks = windowAround(r.plan.rankCount, t.rank, 6)
  for (const [k, rank] of ranks.entries()) {
    const x = (k - (ranks.length - 1) / 2) * Math.min(2.81, 11 / ranks.length)
    const key = 'dispatchRank:' + rank
    const chosen = t.rank === rank
    m.box(
      key,
      [x, -1.784, 0.07],
      [Math.min(2.52, 10.4 / ranks.length), 0.618, 0.08],
      chosen ? p.teal : p.slab,
      'flat',
    )
    label(m, key, x, -1.784, 'Rank ' + rank, chosen ? p.bed : p.sub, 1.58, 0.36, 0.138)
  }
  m.note({
    dock: 'nw',
    point: [-4.21, 2.08, 0.12],
    edge: 'top',
    action: 'kv-16',
    title: '调度侧块键',
    body: '标识前缀内容。它跟着请求走，与这次分到的显存页号无关。',
  })
  m.note({
    dock: 'ne',
    point: [0, 2.08, 0.12],
    edge: 'top',
    action: 'meta',
    title: `Rank ${t.rank} 存储键`,
    body:
      c.tp > 1
        ? '同一块分布在多个 Rank。切换下方的 Rank 可以核对各自的键。'
        : 'Worker 用这个键定位本 Rank 保存的 KV。',
  })
  const col = ranks.indexOf(t.rank)
  m.note({
    dock: 'sw',
    point: [(col - (ranks.length - 1) / 2) * Math.min(2.81, 11 / ranks.length), -2.12, 0.1],
    edge: 'bottom',
    action: 'tp',
    title: `Rank ${t.rank}`,
    body: `本轮有 ${pending.length} 个逻辑块待取。每个 Rank 只接收自己负责的部分。`,
  })
  const idx = Math.max(0, rows.indexOf(i.block))
  const page = e.state.pages.find((pg) => pg.group === t.group && pg.block === rows[idx])
  if (page)
    m.note({
      dock: 'se',
      point: [5.71, rowY(idx), 0.11],
      edge: 'right',
      tone: 'selected',
      action: `page:${page.block}:${page.group}`,
      title: `目标页 P${page.id}`,
      body: `给 B${page.block} 留出的显存页。此时有写入地址，数据还没搬。`,
    })
}

export function delivery(m: Model, j: Journey) {
  const { trace: r, event: e, info: i, target: t } = j,
    p = colors(j.light)
  const s = e.state,
    g = r.prefix
  const n = r.input.length
  const rows: [string, number, string][] = [
    ['原匹配额度', g.local + g.credit, p.blue],
    ['有效前缀', s.ready, p.teal],
    ['重新调度', s.processed, s.failed ? p.bad : p.teal],
  ]
  rows.forEach(([name, count, color], k) => {
    const y = 1.559 - k * 1.06,
      x = -3.48,
      w = 7.7
    label(m, 'pool', -4.713, y, name, p.ink, 2.12, 0.382)
    m.box('pool', [x + w / 2, y, 0], [w, 0.55, 0.053], p.slab, 'flat')
    if (count)
      m.box('pool', [x + (w * count) / n / 2, y, 0.066], [(w * count) / n, 0.469, 0.06], color, 'flat')
    m.box('history', [x + ((t.token + 0.5) * w) / n, y, 0.15], [0.037, 0.676, 0.052], p.orange, 'flat')
    label(m, 'pool', 5.05, y, fmt(count), color, 1.3, 0.439)
  })
  label(
    m,
    'history',
    -3.48 + Math.min(0.93, (t.token + 0.5) / n) * 7.7,
    2.064,
    '#' + (t.token + 1),
    p.orange,
    1.8,
    0.337,
  )
  m.note({
    dock: 'nw',
    point: [-3.48 + Math.min(0.93, (t.token + 0.5) / n) * 7.7, 2.33, 0.11],
    edge: 'top',
    tone: 'selected',
    action: 'history',
    title: `位置 ${t.token + 1}`,
    body:
      t.token < s.ready
        ? `B${i.block} 已就绪，后面的查询会读它的 KV。`
        : `B${i.block} 还没有可用的 KV，必须经过前向。`,
  })
  m.note({
    dock: 'ne',
    point: [5.05, 1.87, 0.11],
    edge: 'top',
    action: 'direct',
    title: '预记位置数',
    body: `本地 ${g.local} 加上外部 ${g.credit}。预记值用于调度，读之前还要核对回执。`,
  })
  m.note({
    dock: 'sw',
    point: [-4.7, -0.85, 0.09],
    edge: 'bottom',
    action: s.failed ? 'rollback' : 'look:pool',
    title: s.failed ? '撤销预记' : '可跳过的前向',
    body: s.failed
      ? `无效页不能读，调度器把起点退回到第 ${s.processed + 1} 个位置。`
      : `从第 ${s.processed + 1} 个位置继续，已经有效的 KV 保留在原页。`,
  })
  m.note({
    dock: 'se',
    point: [5.04, -0.861, 0.12],
    edge: 'bottom',
    action: 'prefill',
    title: '剩余输入',
    body: `后面还有 ${s.need} 个位置，调度器将按预算分批处理。`,
    value: `${n} − ${s.ready} = ${s.need}`,
  })
}

// Each verifier row scores the following position. Keep the last confirmed
// ID on the left, then align each input with the decision it produces.
function verification(m: Model, j: Journey) {
  const { state, verification: batch } = j.event
  if (!batch) return
  const { proposed, accepted } = batch
  const p = colors(j.light),
    pitch = Math.min(3.9, 11.5 / (proposed + 1))
  const x = (n: number) => (n - proposed / 2) * pitch
  const discarded = proposed - accepted
  for (let n = 0; n <= proposed; n++) {
    const k = n === 0 ? 'sampleStep:' + (state.generated.length - 1) : 'spec'
    const decision =
      n < accepted ? '接受 D' + (n + 1) : n > accepted ? '丢弃' : discarded ? '纠正' : '额外输出'
    const color = n === accepted ? p.orange : n < accepted ? p.teal : p.sub
    label(m, k, x(n), 1.91, `输入 ${state.processed + n + 1}`, p.sub, pitch * 0.91, 0.37)
    m.box(k, [x(n), 1.16, 0.035], [pitch * 0.84, 0.88, 0.067], p.slab, 'flat')
    label(m, k, x(n), 1.16, n ? '草稿 D' + n : 'ID ' + state.generated.at(-1), p.ink, pitch * 0.81, 0.45)
    m.path(
      'spec',
      [
        [x(n), 0.67, 0.09],
        [x(n), -0.57, 0.09],
      ],
      color,
      0.021,
      false,
      n > accepted,
    )
    label(m, 'spec', x(n), -0.42, '↓', color, 0.36, 0.51)
    m.box('spec', [x(n), -1.12, 0.035], [pitch * 0.84, 0.86, 0.075], n > accepted ? p.slab : color, 'flat')
    label(m, 'spec', x(n), -1.12, decision, n > accepted ? p.sub : p.bed, pitch * 0.8, 0.45)
    label(
      m,
      'panel:data',
      x(n),
      -1.97,
      n > accepted ? '不提交' : '输出 ' + (state.generated.length + n + 1),
      color,
      pitch * 0.86,
      0.365,
    )
  }
  m.note({
    dock: 'nw',
    point: [x(0), 2.17, 0.13],
    edge: 'top',
    action: 'sampleStep:' + (state.generated.length - 1),
    title: '已确认的输入',
    body: '上一轮返回的 ID 先进入目标模型。它所在行的输出用于核对第一个草稿。',
  })
  m.note({
    dock: 'ne',
    point: [x(proposed), 2.17, 0.13],
    edge: 'top',
    action: 'spec',
    title: `${proposed} 个草稿`,
    body: '每一行预测下一个位置。目标模型一次前向即可并行核对多行。',
  })
  m.note({
    dock: 'sw',
    point: [x(0), -2.24, 0.13],
    edge: 'bottom',
    action: 'panel:data',
    title: `接受前缀 ${accepted} / ${proposed}`,
    body: discarded
      ? `从 D${accepted + 1} 起的 ${discarded} 个草稿不能采用，后续分数也作废。`
      : '全部草稿都通过，最后一行还可以再给出一个结果。',
  })
  m.note({
    dock: 'se',
    point: [x(proposed), -2.24, 0.13],
    edge: 'bottom',
    action: 'panel:theory',
    tone: discarded ? undefined : 'selected',
    title: discarded ? '停止提交' : '目标模型的额外输出',
    body: discarded
      ? '首个未通过的位置改用目标模型的结果，余下推测不能推进 KV 边界。'
      : '最后一个草稿作为输入，预测出额外的 ID。它还没有自己的 KV。',
  })
}

// Only the visible slice becomes geometry. Its weights are still normalized
// over all eligible keys, including the omitted middle columns.
export function forward(m: Model, j: Journey) {
  const { trace: r, info: i, target: t, event: e, attention: row } = j
  const pal = colors(j.light)
  if (e.verification) return verification(m, j)
  if (!e.work || !row) {
    label(m, 'layout', 0, 0, '查看本组的状态页', pal.ink, 9.5, 0.56)
    m.note({
      dock: 'nw',
      point: [-1, 0, 0.07],
      action: 'layout',
      title: '状态页',
      body: '这一组保存递推状态，不能逐行展开 K 和 V。',
    })
    return
  }
  const [from, to] = e.work
  const end = Math.min(to, trackedPositions(r, e))
  const count = Math.max(1, Math.min(7, end - from))
  const queries = seq(count).map((n) =>
    count === 1 ? from : from + Math.round((n * (end - from - 1)) / (count - 1)),
  )
  if (t.query >= from && t.query < end && !queries.includes(t.query)) {
    const nearest = queries.reduce((a, b) => (Math.abs(b - t.query) < Math.abs(a - t.query) ? b : a))
    queries[queries.indexOf(nearest)] = t.query
  }
  const columns = windowAround(end, Math.min(t.token, end - 1), 6)
  for (const key of windowAround(end, end - 1, 4)) if (!columns.includes(key)) columns.push(key)
  const gap = columns.findIndex((v, k) => k > 0 && columns[k - 1] + 1 < v)
  const spacing = Math.min(1.3, 10.22 / (columns.length + (gap < 0 ? 0 : 0.58)))
  const xOf = (k: number) =>
    0.53 + spacing * (k - (columns.length - 1) / 2 + (gap < 0 ? 0 : k < gap ? -0.29 : 0.29))
  const pitch = Math.min(1.18, 2.93 / count)
  const mid = -0.33
  const single = queries.length === 1
  const yOf = (n: number) => mid + ((count - 1) / 2 - n) * pitch
  const labelY = single ? mid + 1.44 : yOf(0) + pitch * 0.5 + 0.38
  const startX = xOf(0) - spacing * 0.57
  const activeRow = queries.indexOf(t.query),
    selectedColumn = columns.indexOf(t.token)
  const valueHue = new T.Color(j.light ? '#44758b' : '#8db9cf')
  const neutral = new T.Color(j.light ? '#eff1ef' : '#22272d')
  const emphasis = new T.Color(pal.orange)
  const lineColor = j.light ? '#888f8f' : '#939ea3'
  const ink = (tint: T.Color, ratio: number) => '#' + neutral.clone().lerp(tint, ratio).getHexString()
  let mask: { x: number; y: number; q: number; k: number } | undefined
  let selectedPoint: [number, number, number] | undefined
  for (const [k, key] of columns.entries()) {
    label(
      m,
      'matrix:' + key,
      xOf(k),
      labelY,
      '' + (key + 1),
      key === t.token ? pal.orange : pal.sub,
      spacing * 0.88,
      0.441,
    )
  }
  if (gap > 0) label(m, 'look:attention', (xOf(gap) + xOf(gap - 1)) / 2, labelY, '⋯', pal.sub, 0.51, 0.42)
  for (const [n, query] of queries.entries()) {
    const active = query === t.query
    const sample = active ? row : attentionRow(r, { ...t, query })
    const max = Math.max(...sample.weights, 1e-12)
    const y = yOf(n)
    label(
      m,
      'use:' + query,
      startX - 0.55,
      y,
      'Q' + (query + 1),
      active ? pal.ink : pal.sub,
      1.09,
      Math.min(0.47, pitch * 0.92),
    )
    for (const [k, key] of columns.entries()) {
      const x = xOf(k)
      const hot = t.token === key
      const ratio = (sample.weights[key] ?? 0) / max
      const action = 'weight:' + query + ':' + key
      const value = Number.isFinite(sample.scores[key])
        ? `α = ${sample.weights[key].toFixed(7)}`
        : key > query
          ? '因果掩码　α = 0'
          : '已排除　α = 0'
      m.hints.set(action, `Q${query + 1} × K${key + 1}　${value}`)
      const height = single ? Math.max(0.06, ratio * 2.12) : pitch * 0.926
      const cy = single ? mid - 1.06 + height / 2 : y
      const depth = 0.034 + ratio * 0.142
      const width = spacing * 0.924
      if (key > query) {
        // Distinguish a structurally impossible query/key pair from a small
        // nonzero weight. The hatching is actual selectable geometry.
        m.box(action, [x, cy, 0.015], [width, height, 0.03], pal.slab, 'flat')
        const tex = new T.Mesh(
          new T.PlaneGeometry(width, height),
          new T.ShaderMaterial({
            uniforms: { ink: { value: new T.Color(lineColor) } },
            vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
            fragmentShader: `uniform vec3 ink;
            void main(){if(mod(gl_FragCoord.x-gl_FragCoord.y,10.)>1.45)discard;
            gl_FragColor=vec4(ink,1.);
            #include <colorspace_fragment>
            }`,
          }),
        )
        tex.position.set(x, cy, 0.036)
        m.addMesh(tex, action)
        if (!mask || mask.k < key) mask = { x, y: cy, q: query, k: key }
      } else {
        const tint = hot ? ink(emphasis, active ? 1 : 0.45) : ink(valueHue, ratio * (active ? 0.79 : 0.39))
        m.box(action, [x, cy, depth / 2], [width, height, depth], tint, 'flat')
      }
      if (hot && active) {
        const top = key > query ? 0.07 : depth + 0.028
        selectedPoint = [x, cy - height * 0.45, top]
        m.box(action, [x, cy - height * 0.5, top], [width + 0.013, 0.045, 0.024], pal.orange, 'flat')
      }
    }
  }

  const keyName = `K${t.token + 1}`
  const keyPoint: [number, number, number] = [xOf(selectedColumn), labelY + 0.28, 0.126]
  const source = t.token < from ? '历史键' : '本轮的键'
  const explicitKV = r.plan.parts[1]?.name === 'V'
  if (selectedColumn >= 0)
    m.note({
      dock: 'nw',
      point: keyPoint,
      action: 'key',
      edge: 'top',
      tone: 'selected',
      title: `${source} ${keyName}`,
      body: !explicitKV
        ? '这是用压缩分量构造的教学向量。实际缓存保存压缩表示。'
        : i.ref
          ? `从 P${i.ref.id} 的偏移 ${i.slot} 取键，与当前查询做点积。`
          : '这一列代表历史位置的键。当前组已无对应页。',
    })
  if (mask) {
    m.note({
      dock: 'ne',
      point: [mask.x + 0.31, mask.y, 0.041],
      edge: 'right',
      action: `weight:${mask.q}:${mask.k}`,
      title: '因果掩码',
      body: `K${mask.k + 1} 在 Q${mask.q + 1} 之后。斜线格的分数置为 −∞，权重为零。`,
    })
  } else if (end - 1 !== t.token) {
    m.note({
      dock: 'ne',
      point: [xOf(columns.length - 1), labelY + 0.28, 0.12],
      edge: 'top',
      action: 'look:pool',
      title: `新增键 K${end}`,
      body: `第 ${end} 个位置写入的 KV，当前查询就能使用。`,
    })
  }
  if (activeRow >= 0)
    m.note({
      dock: 'sw',
      point: [startX - 0.61, yOf(activeRow) - Math.min(0.27, pitch * 0.5), 0.14],
      edge: 'left',
      action: 'use:' + t.query,
      title: `查询 Q${t.query + 1}`,
      body: `图中展示 ${columns.length} 列。Softmax 用这一行的 ${row.scores.filter(Number.isFinite).length} 个有效分数归一化。`,
    })
  const weight = row.weight.toFixed(7)
  const v = fmt(row.values[t.token])
  const contribution = row.contributions[t.token].toFixed(7)
  if (selectedPoint)
    m.note({
      dock: 'se',
      point: selectedPoint,
      action: 'look:attention',
      edge: 'bottom',
      tone: 'selected',
      title: `权重 α = ${weight}`,
      body: !Number.isFinite(row.score)
        ? '这一列被屏蔽，对当前行的输出没有贡献。'
        : explicitKV
          ? `乘以值向量 V${t.token + 1} 的第 ${t.dim} 号分量，得到该列对输出的贡献。`
          : '乘以样本分量，得到该列对教学输出的贡献。',
      value: `α × ${v} ≈ ${contribution}`,
    })
}

export function reduce(m: Model, j: Journey) {
  const { event: e, trace: r, target: t, info: i } = j,
    c = r.scenario,
    p = colors(j.light)
  const op = e.tasks.map((x) => r.tasks[x]).find((t) => t.kind === 'collective')
  if (!op) return
  const work = forwardFor(r, e)?.work
  const output = Boolean(e.state.generated.length)
  const ranks = windowAround(r.plan.rankCount, t.rank, 4)
  const gap = 11.32 / ranks.length
  const half = (ranks.length - 1) / 2
  const currentX = (ranks.indexOf(t.rank) - half) * gap
  m.note({
    dock: currentX > 0 ? 'ne' : 'nw',
    point: [currentX, 2.18, 0.124],
    edge: 'top',
    tone: 'selected',
    action: 'rank:' + t.rank,
    title: `Rank ${t.rank} 的局部结果`,
    body: `本轮计算 ${work ? work[1] - work[0] : e.state.scheduled} 个位置。设备先用自己持有的权重分片做前向。`,
  })
  if (ranks.length > 1)
    m.note({
      dock: currentX > 0 ? 'nw' : 'ne',
      point: [(currentX > 0 ? -1 : 1) * half * gap, 2.18, 0.122],
      edge: 'top',
      action: 'look:pool',
      title: i.ref ? `B${i.block} 留在 P${i.ref.id}` : 'KV 分片',
      body:
        c.tp > 1
          ? '两张卡可以使用同一页号。物理地址属于各自设备，归约不会把两页拼起来。'
          : '不同流水段保留自己负责的层，传递本轮产生的激活。',
    })
  m.note({
    dock: 'sw',
    point: [-2.62, -1.843, 0.09],
    edge: 'bottom',
    action: 'collective',
    title: op.name,
    body:
      c.tp > 1
        ? '对各设备的部分输出逐元素求和。每个参与者都收到相同的归约结果。'
        : c.pp > 1
          ? '前一流水段把输出发给下一段，作为下一层的输入。'
          : '按路由把激活发往专家所在的设备，再汇集专家输出。',
  })
  m.note({
    dock: 'se',
    point: [2.62, -1.843, 0.09],
    edge: 'bottom',
    action: 'look:board',
    title: `通信量 ${bytes(op.bytes ?? 0)}`,
    body:
      c.tp > 1
        ? `按每层一次环形归约估算，这是一个 Rank 在 ${r.plan.layers} 层的发送量。`
        : '教学估算按 4096 个 BF16 分量计算每个位置的激活大小。',
  })
  for (const [k, rank] of ranks.entries()) {
    const x = (k - (ranks.length - 1) / 2) * gap
    const id = 'rank:' + rank
    const start = headIndex(r.plan, c, rank, 0)
    const end = start + r.plan.heads - 1
    const selected = t.rank === rank
    const mark = selected ? p.orange : p.blue
    const w = Math.min(4.6, gap * 0.94)
    label(m, id, x, 1.901, 'Rank ' + rank, p.ink, w, 0.459)
    m.box(id, [x, 1.248, 0.04], [w, 0.562, 0.07], p.slab, 'flat')
    label(
      m,
      id,
      x,
      1.248,
      `${i.ref ? 'P' + i.ref.id + '     ' : ''}H${start}${start === end ? '' : '–' + end}`,
      mark,
      w * 0.89,
      0.369,
    )
    label(m, 'collective', x, 0.585, '局部输出', p.sub, w * 0.94, 0.344)
    const bins = 24
    for (const n of seq(bins)) {
      const px = x + w * 0.9 * ((n + 0.5) / bins - 0.5)
      m.box(id, [px, 0.125, 0.088], [(w * 0.79) / bins, 0.29, 0.048], mark, 'flat')
    }
    m.path(
      'collective',
      [
        [x, -0.135, 0.09],
        [x * 0.92, -0.53, 0.16],
        [x * 0.6, -0.855, 0.14],
        [x * 0.56, -1.104, 0.122],
      ],
      p.teal,
      0.018,
      true,
    )
  }
  m.box('collective', [0, -1.456, 0.056], [8.2, 0.709, 0.096], p.slab, 'flat')
  label(
    m,
    'collective',
    0,
    -1.443,
    work ? `汇合   ${spanName(...work)}   ·   ${output ? 'Decode' : 'Prefill'}` : '汇合本轮结果',
    p.teal,
    7.69,
    0.421,
    0.132,
  )
}

export function logits(m: Model, j: Journey) {
  const pick = j.sampled,
    p = colors(j.light)
  if (!pick) return
  const { coords, channel, candidates } = pick
  const ordered = candidates.slice().sort((a, b) => a.id - b.id)
  const baseline = -0.82
  const max = candidates[0].probability
  for (const [k, candidate] of ordered.entries()) {
    const x = (k - (ordered.length - 1) / 2) * 0.719
    const hot = candidate.id === pick.id
    const color = hot ? p.orange : p.teal
    const h = Math.max(0.04, (candidate.probability / max) * 2.44)
    const id = 'candidate:' + candidate.id
    m.box(id, [x, baseline + h / 2, 0.125], [0.593, h, 0.245], color, 'flat')
    label(m, id, x, -1.191, '' + candidate.id, hot ? p.orange : p.sub, 0.678, 0.35)
  }
  const win = candidates[0]
  const hotX = (ordered.indexOf(win) - (ordered.length - 1) / 2) * 0.719
  const otherX = ((Math.sign(-hotX) * (ordered.length - 1)) / 2) * 0.719
  const other = hotX < 0 ? ordered.at(-1)! : ordered[0]
  const otherY = baseline + Math.max(0.04, (other.probability / max) * 2.44)
  m.note({
    dock: hotX > 0 ? 'ne' : 'nw',
    point: [hotX, baseline + 2.44, 0.23],
    edge: 'top',
    tone: 'selected',
    action: 'candidate:' + win.id,
    title: `选中 ID ${win.id}`,
    body: '柱高表示归一化后的概率。这次用贪心采样，取最高的一列。',
    value: `p = ${(win.probability * 100).toFixed(3)}%`,
  })
  m.note({
    dock: hotX > 0 ? 'nw' : 'ne',
    point: [otherX, otherY, 0.23],
    edge: 'top',
    action: 'candidate:' + other.id,
    title: 'Logit',
    body: `投影给每个候选一个原始分数。ID ${other.id} 的分数为 ${other.value.toFixed(5)}。`,
  })
  if (channel !== null) {
    label(
      m,
      'returnQ',
      -2.65,
      -2.09,
      `Q${coords.query + 1} → O[${coords.dim}] = ${channel.toFixed(6)}`,
      p.ink,
      5.3,
      0.383,
    )
    m.note({
      dock: 'sw',
      point: [-2.65, -2.35, 0.13],
      edge: 'bottom',
      action: 'returnQ',
      title: `末行 Q${coords.query + 1}`,
      body: `取 L${coords.layer} 全局头 H${coords.head} 的输出通道 ${coords.dim} 做教学投影。点击可回看求和。`,
    })
  }
  label(m, 'sampling', 2.74, -2.09, `ID ${win.id}　logit ${win.value.toFixed(5)}`, p.orange, 4.89, 0.407)
  m.note({
    dock: 'se',
    point: [2.74, -2.35, 0.13],
    edge: 'bottom',
    action: 'sampling',
    title: '词表 Softmax',
    body: `用 ${candidates.length} 个候选的分数归一化。这里的概率分配给下一个 ID，与历史键的权重不同。`,
  })
}

export function results(m: Model, j: Journey) {
  if (j.event.kind === 'finish') return completion(m, j)
  const { trace: r, event: e, info: i } = j
  const { generated, processed, pages } = e.state
  const p = colors(j.light),
    c = r.scenario
  const finished = generated.length === c.output
  const visible = windowAround(c.output, Math.max(0, generated.length - 1), 6)
  const step = Math.min(2.72, 11.5 / visible.length)
  for (const [idx, k] of visible.entries()) {
    const x = (idx - (visible.length - 1) / 2) * step
    const done = k < generated.length,
      current = k === generated.length - 1
    const at = r.input.length + k
    const hasKV = done && at < processed
    const col = current ? p.orange : done ? p.teal : p.sub
    const id = done ? (hasKV ? 'position:' + at : 'sampleStep:' + k) : ''
    label(m, id, x, 1.809, '输出 ' + (k + 1), col, step * 0.86, 0.352)
    m.box(done ? id : '', [x, 0.985, 0.043], [step * 0.893, 0.906, 0.092], done ? col : p.slab, 'flat')
    label(
      m,
      done ? id : '',
      x,
      0.985,
      done ? 'ID ' + generated[k] : '…',
      done ? p.bed : p.dim,
      step * 0.8,
      0.425,
    )
    if (!done) continue
    const b = Math.floor(at / c.block)
    const ref = pages.find((pg) => pg.block === b && pg.group === j.target.group)
    m.path(
      id,
      [
        [x, 0.49, 0.106],
        [x, -0.24, 0.114],
      ],
      col,
      0.017,
      false,
      !hasKV,
    )
    label(
      m,
      id,
      x,
      -0.514,
      hasKV ? '#' + (at + 1) : finished ? '停止生成' : '下一轮输入',
      col,
      step * 0.89,
      0.354,
    )
    label(
      m,
      id,
      x,
      -1.019,
      hasKV && ref ? `P${ref.id} [${at % c.block}]` : hasKV ? '已处理' : '尚无 KV',
      p.sub,
      step * 0.88,
      0.321,
    )
  }
  const newest = generated.length - 1
  const current = (visible.indexOf(newest) - (visible.length - 1) / 2) * step
  m.note({
    dock: current > 0 ? 'ne' : 'nw',
    point: [current, 2.083, 0.126],
    edge: 'top',
    tone: 'selected',
    action: 'sampleStep:' + newest,
    title: `新输出 ID ${generated[newest]}`,
    body: finished
      ? '达到生成上限。这次采样后不再调度新一轮前向。'
      : '采样产生一个 ID。到下一轮前向才会为它生成 KV。',
  })
  if (current > 0 && visible[0] < newest) {
    const at = r.input.length + visible[0]
    const page = pages.find((pg) => pg.block === Math.floor(at / c.block) && pg.group === j.target.group)
    if (page && at < processed)
      m.note({
        dock: 'nw',
        point: [(-step * (visible.length - 1)) / 2, 2.08, 0.124],
        edge: 'top',
        action: 'position:' + at,
        title: `输出 ${visible[0] + 1} 已参与前向`,
        body: `它作为第 ${at + 1} 个输入，在 P${page.id} 的偏移 ${at % c.block} 留下 KV。`,
      })
  } else if (current <= 0 && visible.at(-1)! > newest) {
    m.note({
      dock: 'ne',
      point: [(step * (visible.length - 1)) / 2, 2.083, 0.127],
      edge: 'top',
      action: 'decode',
      title: '剩余输出',
      body: `还可生成 ${c.output - generated.length} 个 ID。后面的空格表示尚未采样的位置。`,
    })
  }
  label(m, 'pool', -2.82, -2.097, `${processed} 个 KV 位置`, p.ink, 4.61, 0.44)
  label(m, 'history', 2.82, -2.097, `B${i.block}　${i.ref ? 'P' + i.ref.id : i.state}`, p.sub, 4.61, 0.44)
  m.note({
    dock: 'sw',
    point: [-2.82, -2.362, 0.119],
    edge: 'bottom',
    action: 'look:pool',
    title: '已处理的位置',
    body: `${r.input.length} 个输入位置加 ${processed - r.input.length} 个已回送的位置。最后一个 ID 尚无 KV。`,
  })
  m.note({
    dock: 'se',
    point: [2.82, -2.36, 0.12],
    edge: 'bottom',
    action: 'history',
    title: `位置 ${j.target.token + 1}`,
    body: i.ref
      ? finished
        ? '最后一次查询已结束，回收时才解除这一页的映射。'
        : '本轮采样不改动这一页。下一轮能否读到它取决于注意力范围。'
      : '当前缓存组没有这一位置的页映射。',
  })
}

// The client is done. The scheduler still owns the request's block table.
// Highlight the actual writer separately from the observed, retained page.
function completion(m: Model, j: Journey) {
  const { trace: r, event: e, info, ops } = j
  const p = colors(j.light),
    s = e.state
  const pages = s.pages.filter((pg) => pg.group === j.target.group).sort((a, b) => a.block - b.block)
  const outstanding = ops.filter((op) => op.kind === 'write' && op.end > e.at)
  const waiting = outstanding.length > 0
  const selected = pages.findIndex((pg) => pg.block === info.block)
  const shown = windowAround(pages.length, Math.max(0, selected), 7).map((i) => pages[i])
  const step = 11.21 / Math.max(1, shown.length)

  const banner = [
    ['返回客户端', `${s.generated.length} / ${r.scenario.output} 已交付`, 'sampling'],
    ['Scheduler', `请求级引用   × ${s.pages.length}`, 'pool'],
    ['Worker', waiting ? '等待保存回执' : '没有待结算写入', waiting ? 'transfer' : 'pool'],
  ]
  for (const [k, [labelText, note, id]] of banner.entries()) {
    const x = (k - 1) * 4.15
    const color = k === 0 ? p.teal : k === 2 && waiting ? p.blue : p.ink
    m.box(id, [x, 1.417, 0.04], [3.28, 1.17, 0.089], p.slab, 'flat')
    label(m, id, x, 1.686, labelText, p.sub, 3.06, 0.35)
    label(m, id, x, 1.177, note, color, 3.04, 0.376)
    if (k < 2) line(m, id, x + 1.65, 1.42, x + 2.46, 1.42, color)
  }
  for (const [k, ref] of shown.entries()) {
    const x = step * (k - (shown.length - 1) / 2)
    const key = `page:${ref.block}:${ref.group}`
    const writing = outstanding.some((op) => op.engine === ref.pool && op.block === ref.block)
    const pin = ref.block === info.block
    const col = pin ? p.orange : writing ? p.blue : p.sub
    m.path(
      key,
      [
        [0, 0.796, 0.12],
        [x * 0.18, 0.45, 0.12],
        [x, 0.04, 0.13],
        [x, -0.437, 0.12],
      ],
      col,
      pin || writing ? 0.021 : 0.011,
      false,
      !pin && !writing,
    )
    m.box(key, [x, -0.967, 0.057], [step * 0.934, 0.99, 0.103], p.slab, 'flat')
    label(m, key, x, -0.736, `B${ref.block}  /  P${ref.id}`, col, step * 0.872, 0.355, 0.136)
    label(m, key, x, -1.207, writing ? '写回中' : '持有引用', col, step * 0.875, 0.328, 0.136)
    const fraction = Math.max(0, Math.min(1, s.processed / r.scenario.block - ref.block))
    if (fraction > 0)
      m.box(
        key,
        [x - step * 0.45 * (1 - fraction), -1.507, 0.1],
        [step * 0.9 * fraction, 0.06, 0.026],
        col,
        'flat',
      )
  }
  m.note({
    dock: 'nw',
    point: [-4.16, 2.025, 0.12],
    edge: 'top',
    action: 'sampling',
    title: '客户端已收齐',
    body: `最后一个 ID ${s.generated.at(-1)} 没有再进入前向。KV 写到第 ${s.processed} 个位置。`,
  })
  m.note({
    dock: 'ne',
    point: [4.16, 2.025, 0.13],
    edge: 'top',
    action: waiting ? 'look:transfer' : 'look:pool',
    title: waiting ? '等待保存回执' : '可以回收',
    body: waiting
      ? 'Worker 还在处理写回。客户端此时已无需等待。'
      : '本请求没有待完成的写回，可以归还设备页。',
  })
  const position = (index: number) => step * (index - (shown.length - 1) / 2)
  const index = shown.findIndex((pg) => pg.block === info.block)
  const writer = shown.findIndex((pg) =>
    outstanding.some((op) => op.engine === pg.pool && op.block === pg.block),
  )
  const onRight = writer !== -1 && writer !== index ? writer < index : position(index) > 0
  if (index >= 0)
    m.note({
      dock: onRight ? 'se' : 'sw',
      point: [position(index), -1.538, 0.108],
      edge: 'bottom',
      tone: 'selected',
      action: 'history',
      title: `P${shown[index].id} 仍由 R17 持有`,
      body:
        writer === index
          ? '这一页正在写回。归还之前必须等保存任务完成。'
          : waiting
            ? '这一页没有参与写回。此处按请求延迟回收，仍要一起等。'
            : '调度器将在回收时解除映射。页号随后可以再分配。',
    })
  if (writer >= 0 && index !== writer)
    m.note({
      dock: onRight ? 'sw' : 'se',
      point: [position(writer), -1.539, 0.107],
      edge: 'bottom',
      action: 'look:transfer',
      title: `B${shown[writer].block} 正在写回`,
      body: `这是 P${shown[writer].id} 中的完整块。短尾块不参加这次写回。`,
    })
}
