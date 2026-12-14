import * as T from 'three'
import { heads, transformer, selectionScene } from './learning'
import { chart3d } from './networks'
import { Model, type V3 } from './model'
import { tray, processor, packageModel, dram, disks } from './system'
import { seq, fmt, hex, bytePair, bf16String, bytes } from '../atlas/address'
import { involvesRank, trackedPositions, levels, type Task } from '../flow/trace'
import type { Journey } from '../flow/useJourney'
import { queryUses } from '../flow/access'
import { split, type Scenario } from '../flow/scenario'

import { colors, line, label, windowAround } from './diagram'
import { forward, logits, reduce, entry, lookup, dispatch, delivery, results } from './decisions'

export function sockets(n: number) {
  const cols = n <= 2 ? 1 : n <= 4 ? 2 : 4
  const rows = Math.ceil(n / cols)
  const scale = Math.min(1, 5.36 / (5.42 * cols), 5.08 / (4.26 * rows))
  return seq(n).map((i) => ({
    scale,
    origin: [
      0.08 + ((i % cols) - (cols - 1) / 2) * scale * 5.46,
      0.13 + (i === 0 ? 0.03 : 0),
      (Math.floor(i / cols) - (rows - 1) * 0.5) * scale * 4.42,
    ] as V3,
  }))
}
export const hostMemory: V3 = [4.88, 0, -0.4]
export const storageDrive: V3 = [7.95, 0, -0.8]
// This node stays mounted while all the conceptual layers and the camera move.
export function computeNode(count: number, light: boolean, exploded: boolean, firstRank: number) {
  const m = new Model(light, false, true)
  tray(m)
  processor(m)
  const spread = exploded ? 1 : 0
  for (const [i, r] of sockets(count).entries()) {
    const part = new Model(light, false, true)
    packageModel(part, spread)
    m.mount(part, r.origin, r.scale, (id) =>
      id === 'hbm' ? 'bank:' + (firstRank + i) : id ? 'rank:' + (firstRank + i) : '',
    )
    const [x, y, z] = r.origin
    const w = 5.2 * r.scale
    for (const side of [-1, 1]) {
      m.box(
        'rank:' + (firstRank + i),
        [x + side * w * 0.5, y - 0.19, z],
        [0.058, 0.12, 3.65 * r.scale],
        '#988971',
        'metal',
      )
    }
  }
  m.origin = hostMemory
  dram(m, spread)
  m.origin = storageDrive
  disks(m, spread)
  m.origin = [0, 0, 0]
  // Split power rail, fasteners and service markings.
  for (const side of [-1, 1]) {
    m.box('chip', [side * 7.19 + 2, -0.062, 0], [0.11, 0.065, 5.84], '#616b70', 'metal', 0.02)
    for (let row = 0; row < 30; row++)
      m.box('chip', [2 + side * 7.191, -0.025, -2.79 + 0.191 * row], [0.03, 0.024, 0.079], '#161b1e')
  }
  for (let i = 0; i < 12; i++) {
    const x = 3.7 + i * 0.43
    m.box('transfer', [x, -0.103, 2.15], [0.348, 0.2, 0.393], '#23292e', 'metal', 0.024)
    m.box('transfer', [x, 0.005, 2.15], [0.3, 0.025, 0.33], '#697678')
    for (let j = 0; j < 4; j++)
      m.box('transfer', [x - 0.118 + j * 0.079, 0.02, 2.15], [0.017, 0.013, 0.28], '#353a42')
  }
  m.text('engine', [-4.25, -0.27, 2.37], 1.91, 0.148, 'HOST  /  SYS 0', '#d2c79e', undefined, true)
  m.text(
    'transfer',
    [5.55, -0.26, 2.63],
    3.1,
    0.144,
    'PCIe     01   02   03   04',
    '#b4bdb6',
    undefined,
    true,
  )
  return m.finish()
}
export function devicesOnNode(s: Scenario) {
  return s.deployment === 'cluster' ? Math.min(4, s.tp) : Math.min(8, s.tp * s.pp)
}
function chip(m: Model, j: Journey) {
  const count = devicesOnNode(j.trace.scenario)
  const {
    origin: [x, y, z],
    scale: s,
  } = sockets(count)[j.target.rank % count]
  const lift = j.spread ? 1 : 0
  m.width = 8.34 * s
  m.height = (5.74 + lift * 0.82) * s
  m.angle = 49
  m.yaw = -18
  m.anchorX = x
  m.center = y + (0.46 + lift * 0.49) * s
  m.anchorZ = z
  const die: V3 = [x + 0.65 * s, y + (0.75 + lift * 1.36) * s, z - 0.59 * s]
  const stack: V3 = [x - 1.85 * s, y + (0.78 + lift * 0.98) * s, z + 0.78 * s]
  const packageEdge: V3 = [x + 2.31 * s, y + 0.34 * s, z + 1.52 * s]
  m.note({
    dock: 'ne',
    point: die,
    action: 'tensor',
    title: `Rank ${j.target.rank} 的计算裸片`,
    body: 'Worker 在这张卡上执行模型分片。点开可看当前层的张量。',
  })
  m.note({
    dock: 'sw',
    point: stack,
    action: 'pool',
    title: 'HBM 堆叠',
    tone: 'selected',
    body: j.info.ref
      ? `B${j.info.block} 分配在显存页 P${j.info.ref.id}，${j.info.state}。`
      : '高带宽显存保存本地 KV。块表把逻辑位置映射到设备页。',
  })
  m.note({
    dock: 'se',
    point: packageEdge,
    action: 'explode',
    title: '封装基板',
    body: lift ? '当前分开展示裸片、HBM 和基板。点击复原。' : '基板连接芯片封装和主板。点击分开观察。',
  })
}
function board(m: Model, j: Journey) {
  const { trace, setup, spread } = j,
    c = trace.scenario
  const count = devicesOnNode(c)
  const pal = colors(j.light)
  const unit = c.platform === 'npu' ? 'NPU' : 'GPU'
  const rank = j.target.rank % count
  const r = sockets(count)[rank]
  const [x, y, z] = r.origin
  m.width = 17.15
  m.height = 8.48
  m.yaw = -23
  m.angle = 35
  m.anchorX = 1.9
  m.center = 0.47
  if (j.event.kind === 'collective' && !setup) {
    m.width = 13.2
    m.height = 7.69
    m.anchorX = 0.49
    m.center = 0.81
    m.angle = 43
    const points = sockets(count)
    const offset = Math.floor(j.target.rank / count) * count
    for (const [index, unit] of points.entries()) {
      const [gx, gy, gz] = unit.origin
      const next = points[(index + 1) % points.length]
      const route: V3[] = [
        [gx, gy + 0.84 * unit.scale, gz],
        [gx + (index % 2 ? 1.8 : -1.8), 1.87, gz],
        [next.origin[0], next.origin[1] + 0.84 * unit.scale, next.origin[2]],
      ]
      m.pin(
        'Rank ' + (index + offset),
        'rank:' + (index + offset),
        route[0],
        index % 2 ? -2.31 : 2.38,
        index % 2 ? 1.25 : -1.37,
      )
      if (count > 1) m.path('collective', route, pal.orange, 0.032, true)
    }
    m.pin('并行通信', 'collective', [0.11, 1.52, 0], 0.13, -1.81)
    return
  }
  const cpu: V3 = [-4.01, 0.38, -0.47]
  const compute: V3 = [x, y + (0.77 + (spread ? 1.36 : 0)) * r.scale, z]
  const memory: V3 = [4.88, 1.69 + (spread ? 0.75 : 0), -0.4]
  const disk: V3 = [7.93, 1.24 + (spread ? 0.96 : 0), -0.7]
  if (!setup) {
    const received = j.event.kind === 'receive' && j.event.state.engine === 'D'
    const reading = j.ops.find((op) => op.block === j.info.block && op.kind === 'read')
    const copying = j.ops.find((op) => op.block === j.info.block && op.kind === 'h2d')
    m.note({
      dock: 'nw',
      point: cpu,
      action: 'engine',
      title: received ? 'Decode 调度器' : '主机 CPU',
      body: received
        ? 'D 端接收前缀后，用自己的块表调度 R17。来自 P 端的物理地址不能直接复用。'
        : 'EngineCore 在主机上调度请求，决定本轮计算哪些位置、预留哪些页。',
    })
    m.note({
      dock: 'sw',
      point: compute,
      action: 'rank:' + j.target.rank,
      tone: 'selected',
      title: `${unit} · Rank ${j.target.rank}`,
      body: j.info.ref
        ? `B${j.info.block} 对应这张卡上的 P${j.info.ref.id}。点击可查看计算裸片与显存。`
        : `每张卡用 HBM 保存自己的 KV。当前每个 Rank 有 ${trace.plan.heads} 个本地头。`,
    })
    m.note({
      dock: 'ne',
      point: memory,
      action: 'dram',
      title: '主机内存 DRAM',
      body: copying
        ? reading
          ? '后端读入的数据先到主机内存，再复制到设备。'
          : `B${j.info.block} 已在主机缓存，可直接复制到显存。`
        : '这里既能保留外部缓存，也能在设备和存储之间暂存数据。',
      task: copying?.id,
    })
    m.note({
      dock: 'se',
      point: disk,
      action: 'ssd',
      title: c.backend === 'Posix' ? 'NVMe SSD' : c.backend + ' 后端',
      body: received
        ? c.handoff === 'peer'
          ? '这次 P/D 交接使用实例间传输，后端没有参与交接。'
          : 'D 端从共享后端读取 P 端已经发布的完整块。'
        : c.strategy === 'Off'
          ? '本次关闭了 UCM，不从外部存储复用 KV。'
          : reading
            ? `B${j.info.block} 在后端，本次加载需先读取它。`
            : copying
              ? `B${j.info.block} 跳过了后端读取。切换到其他块可以对比路径。`
              : '后端保存完整的块对象。主机命中时，读路径不会经过这里。',
      task: reading?.id,
    })
  } else {
    m.pin('主机 CPU', 'engine', cpu, -0.59, -1.71)
    m.pin(
      unit + (count > 1 ? ' × ' + count : '') + ' · TP ' + c.tp,
      'rank:' + j.target.rank,
      compute,
      -0.23,
      -2,
    )
    m.pin(
      'HBM',
      'hbm',
      [x - 1.82 * r.scale, y + (0.77 + (spread ? 0.98 : 0)) * r.scale, z + 1.03 * r.scale],
      -0.53,
      2.24,
    )
    m.pin('主机内存', 'dram', memory, 0.025, -1.09)
    m.pin(c.backend === 'Posix' ? 'NVMe SSD' : c.backend, 'ssd', disk, 0.52, -1.18)
  }
  if (count > 1)
    sockets(count).forEach(({ origin, scale }, i) => {
      m.box(
        'rank:' + (j.target.rank - rank + i),
        [origin[0] + 2.29 * scale, 0.39 * scale + 0.1, origin[2]],
        [0.041, 0.015, 2.9 * scale],
        rank === i ? pal.orange : pal.teal,
        'flat',
      )
    })
  if (!setup)
    for (const id of j.event.tasks) {
      const task = trace.tasks[id]
      if (!involvesRank(task, j.target.rank)) continue
      if (task.layer !== undefined && task.layer !== (j.event.kind === 'layerLoad' ? 0 : j.target.layer))
        continue
      if (task.block !== undefined && task.block !== j.info.block) continue
      const before = m.moving.length
      if (task.kind === 'h2d')
        m.path(
          'task:' + id,
          [
            [4.87, 0.47, 1.49],
            [3.52, 0.55, 2.15],
            [2.14, 0.59, 1.69],
            [x + 1.73 * r.scale, 0.82, z + 1.1 * r.scale],
          ],
          pal.teal,
          0.028,
          true,
        )
      if (task.kind === 'read')
        m.path(
          'task:' + id,
          [
            [7.39, 0.78, 0.8],
            [6.77, 0.74, 1.36],
            [5.88, 0.56, 1.54],
          ],
          pal.orange,
          0.034,
          true,
        )
      if (m.moving.length > before) m.moving.at(-1)!.mesh.userData.interval = [task.start, task.end]
    }
}

// Neighbor nodes are deliberately coarser representations than the focused sled.
function fleet(m: Model, j: Journey) {
  const { scenario: c, plan: p } = j.trace,
    pal = colors(j.light)
  const separate = split(c.deployment)
  const count = Math.max(
    1,
    c.dp * Math.ceil(p.rankCount / devicesOnNode(c)),
    c.deployment === 'cluster' ? 2 : 1,
  )
  const currentNode = Math.floor(j.target.rank / devicesOnNode(c))
  const hostIds = windowAround(count, currentNode, 8)
  const roles = separate
    ? c.deployment === 'epd'
      ? ['E', 'P', 'D']
      : ['P', 'D']
    : hostIds.map((i) => (c.deployment === 'parallel' && c.dp > 1 ? 'DP ' + i : 'Node ' + i))
  const columns = Math.min(roles.length, 4)
  const rows = Math.ceil(roles.length / columns)
  const positions = roles.map(
    (_, i): V3 => [((i % columns) - (columns - 1) / 2) * 17 + 2, 0, Math.floor(i / columns) * 10],
  )
  const mediaNow = c.deployment === 'epd' && ['entry', 'encode'].includes(j.event.kind)
  const root = separate
    ? Math.max(0, roles.indexOf(mediaNow ? 'E' : j.event.state.engine))
    : hostIds.indexOf(currentNode)
  const center = positions[root]
  const dx = 2 - center[0],
    dz = -center[2]
  m.width = columns * 17 + 4
  m.height = Math.max(18, (rows + 1) * 9 + 3)
  m.angle = 40
  m.yaw = -13
  m.anchorX = 2 + dx
  m.center = 2
  m.anchorZ = dz + (rows - 1) * 5
  const router: V3 = [2 + dx, 1.6, -10 + dz]
  m.box('engine', router, [7.5, 1.14, 3.42], m.metal, 'metal', 0.19)
  m.box('engine', [router[0], 1.83, router[2] + 1.716], [7, 0.52, 0.07], m.wall, 'matte')
  for (let k = 0; k < 28; k++)
    m.box(
      'engine',
      [router[0] - 3.14 + 0.23 * k, 2.13, router[2] + 1.78],
      [0.14, 0.1, 0.04],
      k % 4 ? pal.teal : pal.orange,
      'flat',
    )
  // Large topologies keep their node-by-node labels for direct selection.
  const annotate = !j.setup && roles.length <= 2 && j.event.kind !== 'collective'
  const routerPoint: V3 = [router[0], 2.1, router[2]]
  if (!annotate) m.pin('Router', 'engine', routerPoint, -0.42, -1.55)
  if (annotate)
    m.note({
      dock: 'nw',
      point: routerPoint,
      action: 'engine',
      title: '路由器',
      body: separate
        ? '把输入发往 Prefill 实例，再把生成请求交给 Decode 实例。'
        : '把请求交给计算实例。具体 token 的调度由实例内的 EngineCore 完成。',
    })
  positions.forEach(([raw, , z0], i) => {
    const x = raw + dx,
      z = z0 + dz
    const id = i === root ? 'board' : 'node:' + roles[i]
    if (i !== root) {
      m.shadow([x, -0.59, z], 16, 8, '#050a10', 0.72)
      m.box(id, [x, -0.05, z], [14.7, 0.92, 6.13], m.wall, 'metal', 0.12)
      m.surface(id, [x, 0.417, z], 14.2, 5.7, 'board')
      for (let k = 0; k < 4; k++) {
        const xx = x - 5 + k * 3.32
        m.box(id, [xx, 0.66, z], [2.9, 0.412, 4.47], m.metal, 'metal', 0.054)
        m.box(id, [xx, 0.9, z], [2.07, 0.127, 3.1], m.wall, 'metal')
        m.surface(id, [xx, 0.967, z], 1.946, 2.98, 'die')
        for (const d of [-1, 1])
          for (let j = 0; j < 12; j++)
            m.box(id, [xx + 1.2 * d, 0.934, z - 1.84 + 0.328 * j], [0.25, 0.2, 0.166], '#807865')
      }
    }
    if (annotate)
      m.note({
        dock: i === 0 ? 'sw' : 'ne',
        point: [x, 0.82, z + 1.25],
        action: id,
        tone: i === root ? 'selected' : undefined,
        title: roles[i] + (i === root ? ' · R17' : ''),
        body: separate
          ? roles[i] === 'P'
            ? 'Prefill 实例计算输入序列并生成首个输出。'
            : 'Decode 实例用交接的 KV 继续生成。'
          : i === root
            ? `当前节点有 ${devicesOnNode(c)} 张计算卡。点开查看显存、主机内存和存储。`
            : '与当前节点协作，通信方式取决于并行配置。',
      })
    if (!annotate)
      m.pin(
        roles[i] + (i === root && !j.setup ? ' · R17' : ''),
        id,
        [x, 0.82, z + 1.25],
        0,
        2.38,
        roles[i] === j.nodeName ? '正在查看' : undefined,
      )
    m.path(
      'engine',
      [
        [router[0], 1.45, router[2] + 1],
        [x, 0.92, z - 5.85],
        [x, 0.83, z - 2.44],
      ],
      i === root ? pal.orange : pal.sub,
      0.062,
      i === root && j.event.kind === 'entry',
      true,
    )
    if (i && (!separate || roles[i] !== 'D' || c.handoff === 'peer')) {
      const active =
        !j.setup && j.event.kind === 'handoff' && roles[i] === (j.event.state.engine === 'D' ? 'D' : 'P')
      m.path(
        separate ? (roles[i] === 'P' ? 'epd' : 'pd') : 'collective',
        [
          [positions[i - 1][0] + dx + 5, 0.86, positions[i - 1][2] + dz],
          [x - 5, 0.86, z],
        ],
        active ? pal.orange : pal.teal,
        0.086,
        active,
      )
    }
  })
  if (c.strategy !== 'Off') {
    const x = 2 + dx,
      z = dz + rows * 10 - 1.6
    m.box('ssd', [x, 0.35, z], [8, 1.6, 3], m.metal, 'metal', 0.12)
    for (let i = 0; i < 8; i++)
      m.box('ssd', [x - 3.3 + 0.94 * i, 1, z], [0.77, 0.6, 2.6], m.wall, 'metal', 0.04)
    if (annotate)
      m.note({
        dock: 'se',
        point: [x, 0.75, z + 1],
        action: 'ssd',
        title: `UCM · ${c.backend}`,
        body:
          separate && c.handoff === 'shared'
            ? 'P 端发布完整块，D 端确认可见后再读入。'
            : '存储端按键保存 KV 对象。图中的连接表示可用路径。',
      })
    if (!annotate) m.pin('UCM · ' + c.backend, 'ssd', [x, 0.75, z + 1], 1.1, 0.72)
    const a = separate ? positions[roles.indexOf('P')] : center
    m.path(
      'transfer',
      [
        [a[0] + dx, 0.28, a[2] + dz + 2],
        [x, 0.22, z - 2.34],
      ],
      pal.blue,
      0.065,
      false,
      true,
    )
    if (separate && c.handoff === 'shared') {
      const d = positions[roles.indexOf('D')]
      m.path(
        'pd',
        [
          [x + 1.2, 0.58, z - 1.52],
          [d[0] + dx, 0.52, d[2] + dz + 2],
        ],
        pal.blue,
        0.082,
        j.event.kind === 'handoff' && j.event.state.engine === 'D',
      )
    }
  }
  if (!j.setup && j.event.kind === 'collective') {
    const units = sockets(devicesOnNode(c))
    for (const [i, unit] of units.entries()) {
      const [x, y, z] = unit.origin
      const s = unit.scale
      const next = units[(i + 1) % units.length].origin
      const rank = currentNode * units.length + i
      m.pin('R' + rank, 'rank:' + rank, [x, y + 0.8 * s, z], i % 2 ? -2.91 : 2.9, i % 2 ? -1.3 : 1.2)
      if (units.length > 1)
        m.path(
          'collective',
          [
            [x, y + 0.83 * s, z],
            [x + (i % 2 ? 1.6 : -1.6), 2.25, z],
            [next[0], next[1] + 0.83 * s, next[2]],
          ],
          pal.orange,
          0.062,
          true,
        )
    }
  }
}

function engine(m: Model, j: Journey) {
  const { trace: r, event: e } = j,
    pal = colors(j.light),
    s = e.state
  if (!j.view.study) {
    if (e.kind === 'entry') return entry(m, j)
    if (e.kind === 'dispatch') return dispatch(m, j)
    if (e.kind === 'resume') return delivery(m, j)
    if (['first', 'output', 'finish'].includes(e.kind)) return results(m, j)
  }
  const jobs = [{ id: 17, done: s.processed, prompt: r.input.length, status: s.status }, ...s.others]
  label(m, 'queue', -4.33, 2.37, '输入进度', pal.sub, 2.7, 0.41)
  for (const [i, job] of jobs.slice(0, 7).entries()) {
    const x = -4.25,
      y = 1.56 - i * Math.min(0.82, 3.76 / Math.max(1, Math.min(6, jobs.length - 1)))
    const key = 'job:' + job.id
    const col = job.id === 17 ? pal.orange : job.status === '被抢占' ? pal.bad : pal.teal
    if (j.inspectJob === job.id) m.box(key, [x, y, 0], [3.04, 0.571, 0.026], pal.slab, 'flat')
    label(m, key, x - 1.01, y, 'R' + job.id, col, 0.71, 0.39)
    for (let k = 0; k < 15; k++) {
      const covered = job.id === 17 ? s.ready : job.done
      const mark = covered / job.prompt > k / 15
      m.box(key, [x - 0.45 + k * 0.117, y, 0.093], [0.089, 0.245, 0.037], mark ? col : pal.dim, 'flat')
    }
    line(
      m,
      key,
      x + 1.43,
      y,
      -1.62,
      0.61 + (1 - i) * 0.112,
      col,
      job.id === 17 && ['entry', 'queue'].includes(e.kind),
    )
  }
  m.box('scheduler', [0, 0.42, 0.07], [3.19, 2.93, 0.13], pal.slab, 'flat')
  label(m, 'scheduler', 0, 1.32, 'Scheduler', pal.ink, 2.68, 0.48, 0.151)
  label(m, 'scheduler', 0, 0.52, `${s.used} / ${r.scenario.budget}`, pal.orange, 2.42, 0.46, 0.16)
  for (let k = 0; k < 26; k++)
    m.box(
      'scheduler',
      [(k - 12.5) * 0.102, -0.038, 0.15],
      [0.077, 0.236, 0.04],
      k < (s.scheduled / r.scenario.budget) * 26
        ? pal.orange
        : k < (s.used / r.scenario.budget) * 26
          ? pal.teal
          : pal.dim,
      'flat',
    )
  label(m, 'budget', 0, -0.587, `R17   +${s.scheduled}`, pal.orange, 2.32, 0.355, 0.16)
  if (s.scheduled && e.kind === 'queue' && jobs.length < 5) {
    const start = s.transferring.length ? r.prefix.local + r.prefix.credit : s.processed
    label(
      m,
      'pool',
      -4.225,
      -1.882,
      `B${Math.floor(start / r.scenario.block)}    偏移 ${start % r.scenario.block}`,
      pal.blue,
      2.93,
      0.36,
    )
  }
  m.box('pool', [0.015, -2.028, 0.04], [3.2, 0.864, 0.12], pal.slab, 'flat')
  label(m, 'pool', 0, -2, 'KV Manager', pal.teal, 2.74, 0.388)
  m.path(
    'pool',
    [
      [0, -1, 0.17],
      [0, -1.6, 0.17],
    ],
    pal.teal,
    0.018,
    e.phase === 4,
  )
  const total = Math.min(6, r.plan.rankCount)
  label(m, 'worker', 4.37, 2.37, 'Worker × ' + r.plan.rankCount, pal.sub, 2.75, 0.4)
  for (const i of seq(total)) {
    const x = 4.2,
      y = 1.56 - i * Math.min(0.87, 2.86 / Math.max(1, total - 1)),
      id = 'rank:' + i
    const fill = s.transferring.length ? pal.orange : pal.teal
    line(m, id, 1.57, 0.63 - i * 0.13, 3.02, y, fill, ['prefill', 'decode', 'dispatch'].includes(e.kind))
    m.box(id, [x, y, 0.067], [2.39, 0.543, 0.085], pal.slab, 'flat')
    label(
      m,
      id,
      x,
      y,
      `RANK ${i}   ${s.transferring.length ? 'WAIT' : s.generated.length ? 'DECODE' : s.scheduled ? 'PREFILL' : 'IDLE'}`,
      fill,
      2.04,
      0.324,
    )
  }
  line(m, 'connector', 1.56, -2, 3.045, -2, pal.blue, e.kind === 'lookup')
  m.box('connector', [4.21, -2, 0.073], [2.44, 0.86, 0.07], pal.slab, 'flat')
  label(m, 'connector', 4.21, -2, 'Connector', pal.blue, 2.18, 0.36)
  const budget = r.scenario.budget
  const peers = s.used - s.scheduled
  const start = s.transferring.length ? r.prefix.local + r.prefix.credit : s.processed
  m.note({
    dock: 'nw',
    point: [-4.32, 2.62, 0.12],
    edge: 'top',
    tone: 'selected',
    action: 'job:17',
    title: 'R17 的进度',
    body: s.ready
      ? `前 ${s.ready} 个位置已有 KV。${s.scheduled ? '本轮从第 ' + (start + 1) + ' 个位置继续。' : '此刻尚未安排新的计算。'}`
      : '进度条只统计已就绪的 KV。请求已入队，前缀还没查。',
  })
  m.note({
    dock: 'ne',
    point: [0.02, 1.91, 0.15],
    edge: 'top',
    action: 'budget',
    title: 'Token 预算',
    body: s.used
      ? `本轮最多算 ${budget} 个位置。R17 分到 ${s.scheduled} 个，同批其他请求分到 ${peers} 个。`
      : `同批请求共享 ${budget} 个计算位置。已命中的前缀不占本轮的前向预算。`,
  })
  m.note({
    dock: 'sw',
    point: [-0.54, -2.456, 0.112],
    edge: 'bottom',
    action: 'look:pool',
    title: 'KV Cache Manager',
    body: `用块表记录 KV 的显存地址。R17 当前持有 ${s.pages.length} 页。`,
  })
  m.note({
    dock: 'se',
    point: [4.23, -2.434, 0.13],
    edge: 'bottom',
    action: r.scenario.strategy === 'Off' ? 'panel:theory' : 'look:transfer',
    title: r.scenario.strategy === 'Off' ? '未启用 UCM' : 'UCM Connector',
    body:
      r.scenario.strategy === 'Off'
        ? '只查显存内的连续前缀。缺失的 KV 由 Worker 重新计算。'
        : !s.scheduled
          ? '调度端查询外部块键，执行端负责把命中数据搬到显存。'
          : s.transferring.length
            ? '先取第一层，后续层的读取会和前向交错执行。'
            : '本轮无需再读外部前缀，Worker 直接使用显存里的 KV。',
  })
}

function pool(m: Model, j: Journey) {
  if (
    (!j.view.study || ['kv-16', 'hash', 'apc', 'rank', 'lookup'].includes(j.view.study)) &&
    j.event.kind === 'lookup' &&
    j.event.state.engine !== 'D'
  )
    return lookup(m, j)
  const { trace: r, info, event: e } = j,
    s = e.state,
    pal = colors(j.light),
    c = r.scenario
  const n = Math.ceil(trackedPositions(r, e) / c.block)
  const columns = windowAround(n, info.block, 9)
  const step = Math.min(2, 10.5 / columns.length)
  const pos = (b: number) => (columns.indexOf(b) - (columns.length - 1) / 2) * step
  const groups = r.plan.groups
  for (const b of columns) {
    const id = 'block:' + b,
      x = pos(b)
    m.box(
      id,
      [x, 1.93, 0.071],
      [step * 0.91, 0.722, 0.135],
      b === info.block ? pal.orange : pal.slab,
      'flat',
    )
    label(m, id, x, 2.01, 'B' + b, b === info.block ? pal.bed : pal.ink, step * 0.78, 0.4, 0.15)
    if (e.kind === 'release') continue
    const count = Math.max(0, Math.min(c.block, s.ready - b * c.block))
    m.box(
      id,
      [x - step * 0.4 * (1 - count / c.block), 1.698, 0.15],
      [Math.max(0.001, (step * 0.8 * count) / c.block), 0.047, 0.01],
      b === info.block ? pal.bed : pal.teal,
      'flat',
    )
  }
  const total = r.plan.pages
  const map = windowAround(Math.max(1, total), info.ref?.id ?? info.returned?.id ?? 5, 24)
  const pitch = 1.34
  const coords = (id: number): V3 => [((id % 8) - 3.5) * pitch, -0.64 - Math.floor(id / 8) * 0.724, 0.02]
  for (const g of groups) {
    if (g.id !== info.group.id) continue
    const pages = s.pages.filter((ref) => ref.group === g.id)
    for (const [i, id] of map.entries()) {
      const [x, y] = coords(i)
      const page = pages.find((q) => q.id === id)
      const released = e.returned?.find((pg) => pg.group === g.id && pg.id === id)
      const pinned = page?.block === info.block
      const fresh = page && s.lastGrant.includes(page.id) && e.kind === 'allocate'
      const action = page
        ? `page:${page.block}:${g.id}`
        : released
          ? 'block:' + released.block
          : 'empty:' + id
      const invalid = s.invalid.includes(id)
      const ready = page && page.block * c.block < s.ready && !invalid
      const fill = invalid ? pal.bad : ready ? pal.teal : page ? pal.blue : pal.dim
      m.box(action, [x, y, pinned ? 0.141 : 0.02], [1.273, 0.62, 0.084], page ? fill : pal.slab, 'flat')
      label(
        m,
        action,
        x,
        y,
        id === 0 ? '∅' : 'P' + id,
        page ? pal.bed : pal.sub,
        1.14,
        0.374,
        pinned ? 0.21 : 0.086,
      )
      if (pinned || fresh || released) {
        const mark = pinned || released?.block === info.block ? pal.orange : fresh ? pal.blue : pal.sub
        m.box(action, [x, y - 0.268, 0.218], [1.154, 0.053, 0.018], mark, 'flat')
      }
      if (page && columns.includes(page.block)) {
        const summary = invalid
          ? '无效'
          : ready
            ? '可读'
            : fresh
              ? s.status === '预留外部目标页'
                ? '预留'
                : '新分配'
              : '待写'
        label(
          m,
          action,
          pos(page.block),
          1.248,
          summary,
          invalid ? pal.bad : pinned ? pal.orange : fill,
          step * 0.86,
          0.273,
          0.332,
        )
        const px = pos(page.block)
        // Reach a lower row through the gutter, never through the page
        // above it. The opposite edge is reserved for the selected label.
        const side = i % 8 < 4 ? 1 : -1
        const gutter = i < 8 ? x : x + (side * pitch) / 2
        const route: V3[] = [
          [px, 1.1, 0.15],
          [px, 0.918, 0.236],
          [gutter, 0.38, 0.305],
        ]
        if (i >= 8) route.push([gutter, 0.04, 0.17], [gutter, y + 0.52, 0.145], [gutter, y + 0.368, 0.15])
        route.push([i < 8 ? x : x + side * 0.39, y + 0.305, 0.172])
        m.path(
          action,
          route,
          pinned ? pal.orange : fresh ? pal.blue : pal.dim,
          pinned || fresh ? 0.025 : 0.014,
          false,
          !pinned,
        )
      }
    }
  }
  if (e.kind === 'release' && info.returned) {
    label(
      m,
      'history',
      0,
      0.54,
      `P${info.returned.id}@${info.returned.generation}    R17 引用  1 → 0`,
      pal.orange,
      10.83,
      0.432,
    )
  }
  const ref = info.ref ?? info.returned
  const blockX = pos(info.block)
  const uses = e.kind === 'release' ? queryUses(r, j.target) : undefined
  m.note({
    dock: 'nw',
    point: [blockX, 2.32, 0.18],
    edge: 'top',
    tone: 'selected',
    action: 'history',
    title: uses?.rounds
      ? `位置 ${j.target.token + 1} · B${info.block}[${info.slot}]`
      : `逻辑块 B${info.block}`,
    body: uses?.rounds
      ? `在 L${j.target.layer}，${uses.prefill} 行 Prefill 和 ${uses.decode} 行 Decode ${c.sparse < 100 ? '可在稀疏筛选前看到' : '可以看到'}这个位置。`
      : `第 ${j.target.token + 1} 个位置落在块内偏移 ${info.slot}。${uses ? '本层没有使用它的查询。' : '细条表示这一块已经有效的范围。'}`,
  })
  const visibleGroups = windowAround(groups.length, info.group.id, 9)
  m.note({
    dock: 'ne',
    point: [5.9, 2.22 - visibleGroups.indexOf(info.group.id) * 0.54, 0.14],
    edge: 'right',
    action: 'look:layout',
    title: `缓存组 G${info.group.id}`,
    body: `共 ${info.group.layers.length} 层使用这张块表。点开可查看 L${j.target.layer} 与其他层的分组。`,
  })
  const selectedIndex = ref ? map.indexOf(ref.id) : -1
  const west = selectedIndex >= 0 && selectedIndex % 8 < 4
  if (ref && selectedIndex >= 0) {
    const [x, y] = coords(selectedIndex)
    const atEdge = selectedIndex % 8 === (west ? 0 : 7)
    const sign = west ? -1 : 1
    const returned = !!info.returned
    const state = returned
      ? '映射已解除'
      : info.usable
        ? '可读'
        : s.invalid.includes(ref.id)
          ? '已失效'
          : '尚不可读'
    m.note({
      dock: west ? 'sw' : 'se',
      point: atEdge ? [x + sign * 0.583, y, 0.19] : [x + sign * 0.594, y - 0.246, 0.22],
      via: atEdge ? undefined : [x + (sign * pitch) / 2, coords(map.length - 1)[1] - 0.42, 0.192],
      edge: atEdge ? (west ? 'left' : 'right') : 'bottom',
      tone: 'selected',
      action: returned ? 'history' : 'look:tensor',
      title: `P${ref.id} ${state}`,
      body: returned
        ? `R17 已归还页引用。P${ref.id} 再分配时，代次会从 ${ref.generation} 变为 ${ref.generation + 1}。`
        : s.invalid.includes(ref.id)
          ? 'Worker 报告数据无效。这一页要等重算完成才能再读。'
          : info.scalar
            ? '页号决定起点，加上页内偏移，得到线性槽号。'
            : '本组存放按块更新的状态，没有逐 token 的 K 和 V。',
      value:
        !returned && info.scalar ? `${ref.id} × ${c.block} + ${info.slot} = ${info.linearSlot}` : undefined,
    })
  }
  const edge = west ? Math.min(7, map.length - 1) : 0
  const [edgeX, edgeY] = coords(edge)
  if (map.length > 0 && selectedIndex !== edge) {
    const zero = map[edge] === 0
    m.note({
      dock: west ? 'se' : 'sw',
      point: [edgeX + (west ? 0.56 : -0.56), edgeY, 0.084],
      edge: west ? 'right' : 'left',
      action: e.kind === 'preempt' ? 'preempt' : zero ? 'blockTable' : 'panel:data',
      title: e.kind === 'preempt' ? '抢占与重算' : zero ? '空块 ∅' : '物理页池',
      body:
        e.kind === 'preempt'
          ? `本卡只有 ${total - 1} 页可分配。被抢占的请求让出页，恢复时要重建 KV。`
          : zero
            ? `P0 只作占位。这张卡其余 ${Math.max(0, total - 1)} 页可供分配。`
            : `这里按页号排列。R17 在 G${info.group.id} 使用 ${s.pages.filter((pg) => pg.group === info.group.id).length} 页。`,
    })
  }

  for (const [row, i] of visibleGroups.entries()) {
    const g = groups[i]
    const x = 5.59,
      y = 2.22 - row * 0.54
    m.box(
      'group:' + g.id,
      [x, y, 0.089],
      [0.71, 0.48, 0.053],
      g.id === info.group.id ? pal.orange : pal.slab,
      'flat',
    )
    label(
      m,
      'group:' + g.id,
      x,
      y,
      'G' + g.id,
      g.id === info.group.id ? pal.bed : pal.ink,
      0.62,
      0.32,
      0.15,
    )
  }
}

function layout(m: Model, j: Journey) {
  const { trace: r, target: t, info } = j,
    pal = colors(j.light)
  const groups = windowAround(r.plan.groups.length, t.group, 7).map((i) => r.plan.groups[i])
  const layers = windowAround(r.plan.layers, t.layer, 12).filter((l) =>
    groups.some((g) => g.layers.includes(l)),
  )
  const x = (i: number) => (i - (layers.length - 1) / 2) * Math.min(1.83, 10.91 / layers.length)
  const step = 10.93 / groups.length
  const center = (id: number) => (id - groups[0].id - (groups.length - 1) / 2) * step
  for (const [i, l] of layers.entries()) {
    const group = groups.find((g) => g.layers.includes(l))!
    const name = group.labels[group.layers.indexOf(l)]
    const id = `layer:${l}:${group.id}`
    const active = l === t.layer
    m.box(
      id,
      [x(i), 1.92, 0.12],
      [Math.min(1.6, 10.26 / layers.length), 0.758, 0.108],
      active ? pal.orange : pal.slab,
      'flat',
    )
    label(
      m,
      id,
      x(i),
      1.94,
      name,
      active ? pal.bed : group.kind === 'FA' ? pal.blue : pal.teal,
      0.8,
      0.405,
      0.19,
    )
    for (const g of groups.filter((gg) => gg.layers.includes(l))) {
      const dest = center(g.id)
      const selected = g.id === t.group && active
      m.path(
        `layer:${l}:${g.id}`,
        [
          [x(i), 1.49, 0.16],
          [x(i), 1, 0.18],
          [dest, -0.61, 0.19],
          [dest, -1.05, 0.17],
        ],
        selected ? pal.orange : g.kind === 'FA' ? pal.blue : pal.teal,
        selected ? 0.04 : 0.014,
        false,
        g.transient,
      )
    }
  }
  for (const g of groups) {
    const cx = center(g.id)
    const id = 'group:' + g.id
    const active = info.group.id === g.id
    m.box(id, [cx, -1.756, 0.044], [Math.min(10.3, step * 0.951), 1.27, 0.07], pal.slab, 'flat')
    m.box(
      id,
      [cx, -1.117, 0.079],
      [Math.min(10.3, step * 0.951), 0.036, 0.014],
      active ? pal.orange : pal.dim,
      'flat',
    )
    label(m, id, cx, -1.464, `G${g.id} · ${g.kind}`, active ? pal.orange : pal.ink, step * 0.9, 0.393)
    const list = windowAround(
      g.width,
      Math.max(0, g.layers.indexOf(t.layer)),
      Math.max(1, Math.floor(step / 0.58)),
    )
    for (const [k, n] of list.entries()) {
      const l = g.layers[n]
      const gap = Math.min(1.56, (step * 0.89) / list.length)
      const xx = cx + (k - (list.length - 1) / 2) * gap
      label(
        m,
        l === undefined ? id : `layer:${l}:${g.id}`,
        xx,
        -2.02,
        g.labels[n] ?? '∅',
        l === t.layer && active ? pal.orange : pal.sub,
        gap * 0.86,
        0.33,
      )
    }
  }
  const g = info.group
  const name = g.labels[g.layers.indexOf(t.layer)]
  const mixed = r.scenario.model === 'mixed'
  const stride = r.plan.groups.filter((other) => other.kind === g.kind).length
  const activeX = x(layers.indexOf(t.layer))
  m.note({
    dock: activeX > 1 ? 'ne' : 'nw',
    point: [activeX, 2.34, 0.18],
    edge: 'top',
    tone: 'selected',
    action: 'look:tensor',
    title: name === 'L' + t.layer ? `模型层 L${t.layer}` : `L${t.layer} · ${name}`,
    body:
      g.kind === 'SWA'
        ? `窗口只覆盖最近 ${g.window} 个位置。层的读写规则决定分组。`
        : g.kind === 'FA'
          ? '全注意力层能读到查询位置及其之前的键。不同层各自保存 KV。'
          : '这里保存模型的状态，布局取决于所选模型。',
  })
  if (mixed) {
    const far = activeX > 1 ? 0 : layers.length - 1
    m.note({
      dock: activeX > 1 ? 'nw' : 'ne',
      point: [x(far), 2.341, 0.18],
      edge: 'top',
      action: 'hybrid',
      title: '按注意力类型分组',
      body: `F 表示全注意力，W 表示滑窗。每组最多 ${g.width} 层，两种规格分开建表。`,
    })
  } else if (layers.length < r.plan.layers)
    m.note({
      dock: activeX > 1 ? 'nw' : 'ne',
      point: [x(activeX > 1 ? 0 : layers.length - 1), 2.34, 0.18],
      edge: 'top',
      action: 'kv-06',
      title: '层规格',
      body: `这里抽取 ${layers.length} / ${r.plan.layers} 层。分组依据缓存规格，与层号是否相邻无关。`,
    })
  const pad = groups.find((group) => group.width > group.layers.length)
  const sx = center(g.id)
  const right = pad && pad !== g ? pad.id < g.id : sx > 0
  m.note({
    dock: right ? 'se' : 'sw',
    point: [sx - (groups.length === 1 ? 2.36 : 0), -2.392, 0.084],
    edge: 'bottom',
    action: 'look:pool',
    title: `G${g.id} 的块表`,
    body:
      mixed && stride > 1 && g.labels.length > 1
        ? `同类层按步长 ${stride} 分组，${g.labels.slice(0, 3).join('、')}${g.labels.length > 3 ? ' 等层' : ''} 共用页号。`
        : `组内 ${g.layers.length} 层共享页号。${info.ref ? 'B' + info.block + ' 映射到 P' + info.ref.id + '。' : '此刻 B' + info.block + ' 没有页号。'}`,
  })
  if (pad)
    m.note({
      dock: right ? 'sw' : 'se',
      point: [center(pad.id) + step * 0.22, -2.37, 0.084],
      edge: 'bottom',
      action: 'kv-06',
      title: '空位 ∅',
      body: '统一组宽后，这一组少了一层。保留空位使各组可以使用相同的页池。',
    })
  else if (groups.length === 1)
    m.note({
      dock: 'se',
      point: [2.4, -2.386, 0.086],
      edge: 'bottom',
      action: 'kv-13',
      title: '每个页号的开销',
      body: `在一个 Rank 上，留给各层的数据合计 ${bytes(r.plan.poolWidth)}。`,
    })
}

function transfer(m: Model, j: Journey) {
  const { trace: r, event: e, info } = j,
    pal = colors(j.light),
    s = e.state
  const loading = j.ops
  const blocks = Array.from(new Set(loading.map((t) => t.block!)))
  const seen = windowAround(blocks.length, Math.max(0, blocks.indexOf(info.block)), 5).map((i) => blocks[i])
  const sites = ['HBM', 'DRAM', r.scenario.backend === 'Posix' ? 'SSD' : r.scenario.backend]
  for (const [k, name] of sites.entries()) {
    const x = (k - 1) * 4.45
    const id = ['pool', 'kv-23', 'kv-21'][k]
    label(m, id, x, 2.125, name, pal.sub, 2.5, 0.5)
    m.box(id, [x, -0.28, 0.062], [2.44, 3.85, 0.06], pal.slab, 'flat')
    for (let i = 0; i < 17; i++) m.box(id, [x, -2 + i * 0.217, 0.094], [2.36, 0.012, 0.01], pal.dim, 'flat')
  }
  for (const [i, b] of seen.entries()) {
    const y = -0.28 + ((seen.length - 1) / 2 - i) * Math.min(1.53, 3.23 / Math.max(1, seen.length - 1))
    const tasks = loading.filter((t) => t.block === b)
    const cold = tasks.find((t) => t.kind === 'read')
    const copy = tasks.find((t) => t.kind === 'h2d')
    const gather = tasks.find((t) => t.kind === 'write' && t.source === 'HBM')
    const publish = tasks.find((t) => t.kind === 'write' && t.target === r.scenario.backend)
    const writing = gather || publish
    const ref = s.pages.find((pg) => pg.group === j.target.group && pg.block === b)
    const page = ref ? 'P' + ref.id : 'B' + b
    if (i === 0) {
      if (gather) {
        m.note({
          dock: 'nw',
          point: [-4.45, 2.46, 0.11],
          edge: 'top',
          action: 'block:' + b,
          title: `源页 ${page}`,
          body: `B${b} 已写满。${b === info.block ? '本页正在写回。' : '追踪的 B' + info.block + ' 不在这一行。'}`,
        })
        m.note({
          dock: 'ne',
          point: [0, 2.46, 0.108],
          edge: 'top',
          action: 'task:' + gather.id,
          title: '聚集到主机',
          body: '将各层的设备段按存储布局收集到一块连续缓冲区。',
          task: gather.id,
        })
      } else if (copy) {
        const mode = copy.layer === undefined ? 'Direct' : `L${copy.layer}`
        m.note({
          dock: 'nw',
          point: [-5.376, y, 0.212],
          edge: 'left',
          action: 'task:' + copy.id,
          title: `${page} 的复制进度`,
          tone: b === info.block ? 'selected' : undefined,
          body:
            copy.layer === undefined
              ? 'H2D 把 KV 从主机拷到显存。拷完一页仍要等整批回执。'
              : '此处只传一层。当前层能否计算，取决于它需要的数据是否就绪。',
          task: copy.id,
        })
        m.note({
          dock: 'ne',
          point: [0, 2.506, 0.12],
          edge: 'top',
          action: 'kv-23',
          title: cold ? 'DRAM 中转槽' : `B${b} 主机命中`,
          body: cold
            ? 'DRAM 是主机内存。先从后端读入缓冲区，再发往显存。'
            : `DRAM 中已有 B${b}。这一路可以直接送到显存，跳过后端读取。`,
          value: `${mode} · Rank ${j.target.rank}`,
        })
      }
    }
    if (i === seen.length - 1 && publish) {
      m.note({
        dock: 'se',
        point: [5.38, y, 0.211],
        edge: 'right',
        action: 'task:' + publish.id,
        title: `写入 ${r.scenario.backend}`,
        body: `发布完成后，下一个请求才能从后端找到 B${b}。`,
        task: publish.id,
      })
      m.note({
        dock: 'sw',
        point: [-4.45, -2.226, 0.086],
        edge: 'bottom',
        action: 'save',
        title: '持有页引用',
        body: '写回与推理可以重叠。收到请求级保存回执后，调度器才能归还源页。',
      })
    }
    if (i === seen.length - 1 && copy) {
      if (cold)
        m.note({
          dock: 'se',
          point: [5.37, y, 0.216],
          edge: 'right',
          action: 'task:' + cold.id,
          title: `B${b} 后端读取`,
          tone: b === info.block ? 'selected' : undefined,
          body: `主机没有 B${b}。先读到中转槽，读完后才能发起复制。`,
          task: cold.id,
        })
      m.note({
        dock: 'sw',
        point: [-4.45, -2.22, 0.096],
        edge: 'bottom',
        action: 'look:pool',
        title: copy.layer === undefined ? '等待远端 KV' : '按层等待',
        body:
          copy.layer === undefined
            ? `R17 暂停前向。${s.used ? '同批其他请求仍使用了 ' + s.used + ' 个预算位置。' : '目标页已预留，仍占显存。'}`
            : `只等待 L${copy.layer} 的输入。下一层可以在本层前向时预取。`,
      })
    }
    const key = 'block:' + b
    const col = b === info.block ? pal.orange : pal.teal
    for (let part = 0; part < 3; part++) {
      if (part === 2 && !cold && !writing) continue
      const x = (part - 1) * 4.45
      const op = part === 0 ? copy : part === 1 ? (cold ?? gather) : publish
      const id = op ? 'task:' + op.id : key
      const text = part === 0 && ref ? 'P' + ref.id : 'B' + b
      if (op) {
        m.box(id, [x, y, 0.147], [1.945, 0.654, 0.067], pal.dim, 'flat')
        m.box(id, [x, y, 0.19], [1.905, 0.607, 0.036], pal.bed, 'flat')
        label(m, id, x, y + 0.064, text, col, 1.77, 0.39, 0.239)
        m.meter(id, [x, y - 0.212, 0.24], 1.74, col, op.start, op.end, !writing)
      } else {
        m.box(key, [x, y, 0.17], [1.93, 0.64, 0.072], col, 'flat')
        label(m, key, x, y, text, pal.bed, 1.58, 0.42, 0.229)
      }
      if (seen.length <= 2) {
        const title =
          part === 0
            ? writing
              ? '设备源页'
              : '预留目标'
            : part === 1
              ? writing
                ? '主机缓冲'
                : cold
                  ? '中转槽'
                  : '主机已有'
              : writing
                ? '提交发布'
                : '后端已有'
        label(m, id, x, y - 0.54, title, pal.sub, 2.22, 0.31)
      }
    }
    function route(t: Task, x0: number, x1: number) {
      const id = 'task:' + t.id
      const from = m.moving.length
      line(m, id, x0, y, x1, y, col, true)
      for (const item of m.moving.slice(from)) item.mesh.userData.interval = [t.start, t.end]
      label(
        m,
        id,
        (x0 + x1) / 2,
        y + 0.3,
        (x1 < x0 ? '← ' : '') + bytes(t.bytes ?? 0) + (x1 > x0 ? ' →' : ''),
        pal.ink,
        2.21,
        0.316,
      )
    }
    if (cold) route(cold, 3.45, 1)
    if (copy) route(copy, -1, -3.45)
    if (writing) {
      for (const task of tasks.filter((t) => t.kind === 'write')) {
        if (task.source === 'HBM') route(task, -3.45, -1)
        else route(task, 1, 3.45)
      }
    }
  }
  if (!seen.length) {
    m.note({
      dock: 'nw',
      point: [-4.45, 2.45, 0.113],
      edge: 'top',
      action: 'look:pool',
      title: 'HBM · 设备显存',
      body: info.ref
        ? `B${info.block} 对应 P${info.ref.id}，${info.state}。`
        : `B${info.block} 没有映射到本组的设备页。`,
    })
    m.note({
      dock: 'ne',
      point: [4.45, 2.45, 0.113],
      edge: 'top',
      action: 'kv-21',
      title: '存储后端',
      body:
        r.scenario.strategy === 'Off'
          ? '未启用 UCM。本次请求没有外部读写。'
          : '本步没有读写任务，图中只显示各级存储的位置。',
    })
    m.note({
      dock: 'sw',
      point: [0, -2.2, 0.113],
      edge: 'bottom',
      action: 'kv-23',
      title: 'DRAM · 主机内存',
      body: '缓存和中转缓冲区都可以使用主机内存，是否读盘取决于驻留位置。',
    })
  }
}

import { vertex, fragment } from './tensorShader'

function tensor(m: Model, j: Journey) {
  const { target: t, info, trace: r } = j
  const { heads, parts } = r.plan
  const { block, order } = r.scenario
  const pal = colors(j.light)
  const d = info.kind.width
  if (!info.scalar) {
    const n = info.group.kind === 'State' ? 2 : 3
    for (const i of seq(n)) {
      const y = (n / 2 - 0.5 - i) * 1.6
      m.plate('layout', [0, y, 0.06], 8.4, 1.28, i ? pal.blue : pal.teal, 72, true)
      label(
        m,
        'layout',
        0,
        y,
        (info.group.kind === 'State' ? ['Conv', 'SSM'] : ['Long KV', 'Indexer', 'Window'])[i],
        pal.ink,
        6,
        0.6,
      )
    }
    m.pin('查看分量布局', r.scenario.model === 'v4' ? 'kv-04' : 'kv-05', [3.77, 0.51, 0.12], 0.4, -0.73)
    return
  }
  const pitch = Math.min(1.32, 5.27 / Math.max(1, heads - 1))
  const headX = (h: number) => (h - (heads - 1) / 2) * Math.min(1.26, 8.7 / heads)
  const partX = (i: number) => 5.32 - (parts.length - 1 - i) * 1.19
  const extent = [5.96, 4.04] as const
  for (let h = 0; h < heads; h++) {
    const x = (h - (heads - 1) / 2) * pitch
    const mesh = new T.Mesh(
      new T.PlaneGeometry(...extent),
      new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        toneMapped: false,
        uniforms: {
          dims: { value: [d, block] },
          cursor: { value: [t.dim, info.slot] },
          stride: { value: [info.tokenStride, info.headStride] },
          head: { value: h },
          selected: { value: t.head },
          light: { value: Number(j.light) },
          total: { value: block * heads * d },
        },
      }),
    )
    mesh.position.set(x, 0.075 * (h - t.head), 0.12 - Math.abs(h - t.head) * 0.38)
    mesh.rotation.set(-0.095, -0.235, 0.034)
    mesh.userData.grid = [d, block, h, t.head]
    m.addMesh(mesh, 'head:' + h)
    if (h === t.head) {
      // Use the shader's UV convention, including the half-cell offset.
      // Picking the end of the leader must recover the very same scalar.
      mesh.updateMatrix()
      const point = new T.Vector3(
        ((t.dim + 0.5) / d - 0.5) * extent[0],
        (0.5 - (info.slot + 0.5) / block) * extent[1],
        0,
      )
        .applyMatrix4(mesh.matrix)
        .toArray()
      m.note({
        dock: 'nw',
        point,
        edge: 'top',
        tone: 'selected',
        action: 'look:bits',
        title: `第 ${t.dim} 号分量`,
        body: j.access?.created
          ? `本轮在偏移 ${info.slot} 写入的样本值。前向完成后，这一槽才可供后续步骤读取。`
          : info.usable
            ? `十字交点是偏移 ${info.slot}、通道 ${t.dim} 的一个 BF16 值。`
            : `偏移 ${info.slot}、通道 ${t.dim} 的布局试算。此刻没有可读的设备值。`,
        value: info.bits !== null ? `${bytePair(info.bits)} → ${bf16String(info.bits)}` : undefined,
      })
    }
    label(m, 'head:' + h, headX(h), -2.53, 'H' + h, h === t.head ? pal.orange : pal.ink, 0.96, 0.348, 0.12)
  }

  for (const [i, k] of parts.entries()) {
    const x = partX(i)
    m.box('part:' + i, [x, 2.54, 0.2], [1.12, 0.54, 0.07], i === t.part ? pal.orange : pal.slab, 'flat')
    label(m, 'part:' + i, x, 2.535, k.name, i === t.part ? pal.bed : pal.ink, 1.03, 0.32, 0.26)
  }
  const partName = info.kind.name
  const stride = info.tokenStride
  m.note({
    dock: 'ne',
    point: [partX(t.part), 2.84, 0.2],
    edge: 'top',
    tone: 'selected',
    action: 'look:attention',
    title: partName === 'K' ? '键向量 K' : partName === 'V' ? '值向量 V' : partName,
    body:
      partName === 'K'
        ? '查询与键的点积决定匹配分数。换到 V 可看被加权的值。'
        : partName === 'V'
          ? '每行都是一个位置的值向量。Attention 用整行权重对它们求加权和。'
          : '这是压缩布局中的一个分量，实际计算按相应模型的格式进行。',
  })
  m.note({
    dock: 'sw',
    point: [headX(t.head), -2.935, 0.136],
    edge: 'bottom',
    action: 'tp',
    title: `本地 KV 头 H${t.head}`,
    body: `Rank ${t.rank} 保存 ${heads} 个头。当前这一张对应全局头 H${info.globalHead}。`,
  })
  const edge = heads === 1 ? 2.64 : Math.min(5.26, (pitch * (heads - 1)) / 2 + 2.78)
  m.note({
    dock: 'se',
    point: [edge, -1.71, 0.07],
    edge: 'right',
    action: 'kv-13',
    title: `${order} 步长`,
    body: `固定头和通道，沿位置方向移动一行，地址增加 ${fmt(stride * 2)} 字节。`,
    value: `${fmt(stride)} × 2 B`,
  })
}

function attention(m: Model, j: Journey) {
  const { target: t, info, attention: row } = j,
    pal = colors(j.light)
  if (!row) {
    tensor(m, j)
    return
  }
  const shown = windowAround(Math.max(j.trace.input.length, t.query + 1, t.token + 1), t.token, 12)
  const pitch = Math.min(0.802, 9.48 / shown.length)
  const max = Math.max(...row.weights)
  for (const [i, k] of shown.entries()) {
    const x = (i - (shown.length - 1) / 2) * pitch
    const key = 'matrix:' + k
    const active = k === t.token
    const visible = Number.isFinite(row.scores[k])
    const color = active ? pal.orange : visible ? pal.teal : pal.dim
    label(m, key, x, 1.53, String(k + 1), color, pitch * 0.91, 0.37)
    const v = visible ? Math.max(0.026, (1.62 * row.weights[k]) / (max || 1)) : 0.022
    m.box(key, [x, -0.51 + v / 2, 0.138], [pitch * 0.84, v, 0.38], color, 'flat')
    label(m, key, x, -0.917, visible ? row.scores[k].toFixed(2) : '−∞', color, pitch * 0.96, 0.313, 0.25)
  }
  const count = row.scores.filter(Number.isFinite).length
  const pos = (shown.indexOf(t.token) - (shown.length - 1) / 2) * pitch
  const masked = !Number.isFinite(row.score)
  const cause = t.token > t.query ? '因果掩码' : !info.visible ? '滑动窗口' : '稀疏筛选'
  const right = pos > 0
  const valueName = j.trace.plan.parts[1]?.name === 'V' ? `V${t.token + 1}[${t.dim}]` : '样本分量'
  const id = `${valueName} = ${fmt(row.values[t.token])}`
  const sum = `O[${t.dim}] = ${row.result.toFixed(7)}`
  label(m, 'value', -2.81, -1.98, id, pal.sub, 5.21, 0.43)
  label(m, 'softmax', 2.78, -1.98, sum, pal.ink, 5.05, 0.43)
  m.note({
    dock: right ? 'nw' : 'ne',
    point: [((right ? -1 : 1) * (shown.length - 1) * pitch) / 2, 1.81, 0.118],
    edge: 'top',
    action: 'softmax',
    title: '整行 Softmax',
    body: `图中展示 ${shown.length} 列，分母包含 ${count} 个有效分数。柱高表示权重。`,
  })
  m.note({
    dock: right ? 'ne' : 'nw',
    point: [pos, 1.823, 0.126],
    edge: 'top',
    action: 'key',
    tone: 'selected',
    title: masked ? cause : `位置 ${t.token + 1} 的分数`,
    body: masked
      ? `Q${t.query + 1} 不读取 K${t.token + 1}。该列不计入分母，归一化后的权重为零。`
      : `查询与键做点积，再除以 √${row.width}，得到 ${row.score.toFixed(4)}。`,
    value: `α = ${row.weight.toFixed(7)}`,
  })
  m.note({
    dock: 'sw',
    point: [-2.81, -2.25, 0.13],
    edge: 'bottom',
    action: 'value',
    title: '单列贡献',
    tone: 'selected',
    body: `权重乘上 ${valueName}，就是这一列加到输出里的数。`,
    value: `α × ${fmt(row.values[t.token])} ≈ ${row.contributions[t.token].toFixed(7)}`,
  })
  m.note({
    dock: 'se',
    point: [2.78, -2.26, 0.13],
    edge: 'bottom',
    action: 'panel:data',
    title: `输出通道 ${t.dim}`,
    body: '把所有列在这个通道上的贡献相加，得到这一行的输出。',
  })
}
function bits(m: Model, j: Journey) {
  const { info } = j,
    pal = colors(j.light)
  const probe = j.view.study === 'kv-17' ? j.byteProbe : null
  const raw = probe ? probe.bits : info.bits
  const offset = probe ? probe.offset : info.fileOffset
  if (raw === null) {
    if (probe) label(m, 'kv-17', 0, 0, '暂未取得有效的两个字节', pal.sub, 8.5, 0.47)
    else tensor(m, j)
    return
  }
  label(m, 'kv-17', 0, 1.63, `${bytePair(raw)}     →     0x${hex(raw, 4)}`, pal.ink, 8.92, 0.701)
  for (const i of seq(16)) {
    const x = (i - 7.5) * 0.66
    const on = (raw >> (15 - i)) & 1
    const col = i === 0 ? pal.orange : i < 9 ? pal.blue : pal.teal
    const key = 'kv-20'
    m.box(key, [x, 0.12, 0], [0.59, 1.02, 0.146], on ? col : pal.slab, 'flat')
    label(m, key, x, 0.12, String(on), on ? pal.bed : col, 0.5, 0.487)
  }
  for (const [i, name] of ['符号', '指数', '尾数'].entries()) {
    const x = [-4.95, -1.96, 2.93][i]
    label(m, 'kv-20', x, -0.776, name, [pal.orange, pal.blue, pal.teal][i], 0.98, 0.276)
  }
  const sign = raw >>> 15,
    exponent = (raw >>> 7) & 255,
    fraction = raw & 127
  const normal = exponent > 0 && exponent < 255
  m.note({
    dock: 'nw',
    point: [-4.95, 0.67, 0.081],
    edge: 'top',
    action: 'kv-20',
    tone: 'selected',
    title: '符号位',
    body: `最高位是 ${sign}，符号因子为 ${sign ? '−1' : '+1'}。`,
  })
  m.note({
    dock: 'ne',
    point: [1.33, 2.07, 0.125],
    edge: 'top',
    action: 'kv-17',
    title: '小端字节序',
    body: `低地址先存 ${hex(raw & 255)}，高地址再存 ${hex(raw >>> 8)}。拼成 16 位即 0x${hex(raw, 4)}。`,
  })
  m.note({
    dock: 'sw',
    point: [-1.96, -1.017, 0.122],
    edge: 'bottom',
    action: 'kv-20',
    title: '8 位指数',
    body: normal
      ? `读出 ${exponent}，减去偏置 127，实际指数为 ${exponent - 127}。`
      : '全零或全一指数有专门的解码规则。',
  })
  m.note({
    dock: 'se',
    point: [2.93, -1.018, 0.12],
    edge: 'bottom',
    action: 'kv-20',
    title: '7 位小数',
    body: normal
      ? '正规数有一位隐含的 1。七位小数给出其余精度。'
      : '特殊编码需结合指数判断，不补隐含的 1。',
    value: normal ? `1 + ${fraction}/128 = ${1 + fraction / 128}` : undefined,
  })
  label(m, 'kv-17', 0, -1.94, 'BF16   ' + bf16String(raw), pal.ink, 5.3, 0.596)
  if (probe && offset !== null)
    label(m, 'kv-17', 0, -2.66, `文件偏移 +${fmt(offset)} B`, pal.orange, 8.82, 0.386)
}

const scenes = {
  board,
  chip,
  fleet,
  engine,
  pool,
  layout,
  tensor,
  attention,
  bits,
  transfer,
  forward,
  logits,
  reduce,
}
export function project(j: Journey) {
  const m = new Model(j.light, true)
  const local = j.projection
  const useDiagram = local && levels[j.focus] >= 2 && local.data.series.length > 0
  if (local && useDiagram) {
    const { data, h, selected, topic } = local
    const child = new Model(j.light, true)
    if (data.layout) heads(child, topic.id, data.layout, j.point[1])
    else if (['model', 'embed', 'norm', 'ffn', 'residual'].includes(topic.id))
      transformer(child, h, selected, Math.max(0, data.focus), topic.id)
    else if (topic.kind === 'sparse') selectionScene(child, data.series, j.point[1])
    else chart3d(child, data.series, data.focus, j.point[1])
    const factor = Math.min(12 / child.width, 6.77 / child.height)
    m.mount(child, [0, -child.center * factor, 0], factor, (key) =>
      key.startsWith('cell:') ? key.replace('cell:', 'sampleCell:') : key,
    )
  } else scenes[j.focus](m, j)
  m.finish()
  if (levels[j.focus] >= 2) {
    // The physical assembly stays in the world. Analytical views use a
    // clear field so the board cannot be mistaken for a tensor layer.
    const pitch = j.focus === 'tensor' ? 0.295 : 0.39
    const scale = [1, 1, 0.94, 0.824, 0.706, 0.558][levels[j.focus]]
    m.root.rotation.set(-pitch, -0.134, 0, 'YXZ')
    const anchor = sockets(devicesOnNode(j.trace.scenario))[j.target.rank % devicesOnNode(j.trace.scenario)]
    const origin: V3 =
      j.focus === 'engine'
        ? [-4, 0.43, 0]
        : j.focus === 'transfer'
          ? [4.75, 0.68, 0.1]
          : [anchor.origin[0] - 1.82 * anchor.scale, 0.78, anchor.origin[2]]
    m.root.position.set(
      j.focus === 'engine' ? -1.46 : j.focus === 'transfer' ? 3.76 : origin[0] + 0.85,
      3.45,
      1.77,
    )
    m.root.userData.origin = origin
    m.root.scale.setScalar(scale)
    m.root.updateMatrixWorld(true)
    m.width = 14.43 * scale
    m.height = 7.63 * scale
    m.yaw = j.focus === 'transfer' ? -20 : j.focus === 'engine' ? -3 : j.focus === 'tensor' ? -23 : -10
    m.angle = j.focus === 'bits' ? 23 : j.focus === 'pool' ? 39 : 29
    m.center = m.root.position.y
    m.anchorX = m.root.position.x
    for (const pin of m.marks) {
      pin.point = new T.Vector3(...pin.point).applyMatrix4(m.root.matrixWorld).toArray()
      pin.dx *= scale
      pin.dy *= scale
    }
  }
  return m
}
