import type { RefObject } from 'react'
import * as T from 'three'
import type { Beat } from '../guide/flow'
import { guideLabels } from '../guide/labels'
import { bytes } from '../atlas/address'
import { blockStatus, transferAt, type Selection } from './selection'
import type { Rig } from './useCamera'
import type { Space, SceneAnchor } from './spatial'
import type { Journey } from '../flow/useJourney'
import { isMoe } from '../flow/scenario'

type Note = { at: SceneAnchor; label: string; value: string; action: string; left?: boolean }
function notes(j: Journey, rig: Rig, s: Selection, time: number): Note[] {
  const { trace: r, event: e, target: t, info: i } = s,
    p = r.plan,
    c = r.scenario
  const status = blockStatus(s, time),
    state = e.state
  const pos = '#' + (t.token + 1),
    b = 'B' + i.block,
    page = i.ref ? 'P' + i.ref.id : '未分配'
  const row = s.row
  const op = transferAt(s, time)
  const consumed = s.readsHistory && row
  const system = c.platform === 'cuda' ? 'GPU' : 'NPU'
  const model = c.model === 'mixed' ? 'FA + SWA' : c.model.toUpperCase()
  const hardware = `${p.rankCount} × ${system}`
  const input = `${r.input.length} token`
  const group = `G${t.group} · ${i.group.kind}`
  const mapping = i.ref ? `${b}[${i.slot}] → ${page}` : `${b} · 偏移 ${i.slot}`
  const origin = i.source === '未查询' ? '还未查询' : i.source
  const busy = state.others.filter((o) => o.used).map((o) => 'R' + o.id)
  const pending = e.kind === 'wait'
  const computing = s.tasks.find(
    (k) => k.kind === 'compute' && k.layer !== undefined && k.start <= time && time < k.end,
  )
  const scope = rig.visible
    ? rig.lens
    : j.focus === 'chip'
      ? 'chip'
      : j.focus === 'fleet'
        ? 'network'
        : 'hardware'
  const result: Note[] = []
  const add = (at: SceneAnchor, label: string, value: string, action: string, left = false) =>
    result.push({ at, label, value, action, left })
  if (scope === 'overview' || scope === 'side') {
    if (rig.landing) {
      add('output', '模型', `${model} · ${p.layers} 层`, 'focus:model')
      add(
        c.strategy === 'Off' ? 'runner' : 'connector',
        '执行',
        c.strategy === 'Off' ? 'vLLM · APC' : 'vLLM × UCM',
        'focus:execution',
      )
      add('tensor', '数据', `KV · ${p.groups.length} 组`, 'focus:data')
      add('die', '硬件', hardware, 'focus:hardware')
      return result
    }
    add(
      'layer',
      computing
        ? `L${computing.layer} 正在计算`
        : pending
          ? '等待前缀'
          : consumed
            ? `Q${t.query + 1} × K${t.token + 1}`
            : `L${t.layer} · ${model}`,
      e.work ? `位置 ${e.work[0] + 1}–${e.work[1]}` : pending ? 'Prefill 尚未开始' : input,
      'focus:model',
    )
    add(
      'scheduler',
      pending ? 'R17 等待回执' : `R17 · 第 ${state.round} 轮`,
      pending && busy.length ? busy.join('、') + ' 继续执行' : state.status,
      'focus:execution',
      true,
    )
    add(i.ref ? 'page' : 'block', mapping, pending ? `${status} · 有效 ${state.ready}` : status, 'focus:data')
    add(
      op ? 'moving' : i.ref ? 'hbm' : origin === 'DRAM' ? 'ram' : 'die',
      op?.name ?? `Rank ${t.rank} · ${system}`,
      op
        ? `${op.source ?? '设备'} → ${op.target ?? '通信组'}`
        : i.ref
          ? '显存池 · ' + bytes(p.poolWidth) + '/页'
          : origin,
      'focus:hardware',
      true,
    )
  } else if (scope === 'model' || scope === 'attention') {
    add('token', pos + ' · 输入序列', `ID ${r.tokens[t.token]} · ${input}`, 'track', true)
    add(
      'layer',
      `L${t.layer} · ${group}`,
      row
        ? `Q${t.query + 1} · α = ${row.weight.toFixed(7)}`
        : i.group.kind === 'SWA'
          ? `窗口 ${i.group.window} · ${i.visible ? '可见' : '排除 ' + pos}`
          : p.parts.map((a) => a.name).join(' / '),
      'focus:attention',
    )
    const route =
      isMoe(c.model) && !e.verification
        ? r.model.forward(t.query, t.layer).experts.map((expert) => expert.id)
        : null
    add(
      'output',
      route ? 'MoE · 路由示例' : e.verification ? '草稿验证' : '输出投影',
      route
        ? '专家 ' + route.join('、')
        : e.verification
          ? '接受 ' + e.verification.accepted + ' / ' + e.verification.proposed
          : `已生成 ${state.generated.length} / ${c.output}`,
      route ? 'moe' : 'logits',
    )
  } else if (scope === 'execution') {
    add(
      'queue',
      e.evicted?.length ? '队尾抢占' : 'EngineCore',
      e.evicted?.length
        ? e.evicted.map((id) => 'R' + id).join('、') + ' 让出物理页'
        : busy.length
          ? busy.join('、') + ' 占用预算'
          : `${state.others.length} 条其他请求`,
      'scheduler',
      true,
    )
    add(
      'scheduler',
      'Scheduler',
      `已用 ${state.used} / ${c.budget} · R17 占 ${state.scheduled}`,
      'scheduler',
      true,
    )
    add('runner', 'Model Runner', e.work ? `本轮 ${e.work[1] - e.work[0]} 个位置` : state.status, 'detail')
    if (c.strategy !== 'Off')
      add(
        'connector',
        p.connector + ' Connector',
        state.transferring.length ? `${state.transferring.length} 块待交付` : c.backend,
        'connector',
      )
  } else if (scope === 'groups') {
    const label = i.group.labels[i.group.layers.indexOf(t.layer)]
    add(
      'member',
      label + ' · L' + t.layer,
      i.group.kind === 'SWA' ? `滑窗 ${i.group.window}` : '全注意力',
      'focus:model',
      true,
    )
    add('lookup', `G${t.group} · B${i.block}`, i.ref ? 'P' + i.ref.id : '尚未分配', 'focus:data')
  } else if (scope === 'data') {
    add(
      'group',
      group,
      '层 ' + i.group.labels.slice(0, 3).join(' · ') + (i.group.layers.length > 3 ? ' …' : ''),
      ['mixed', 'full'].includes(c.model) ? 'focus:groups' : 'manager',
      true,
    )
    add('block', pos + ' · ' + b, `偏移 ${i.slot} · ${origin}`, 'track', true)
    add(
      'page',
      i.ref ? page + ' · ' + status : '物理页池',
      i.ref ? '槽 ' + i.linearSlot : `占用 ${state.occupied} / ${p.pages} 页`,
      'focus:tensor',
    )
    add(
      'tensor',
      `L${t.layer} · H${t.head}`,
      i.scalar ? (i.ref ? i.kind.name + ' · ' + c.order : '布局示意') : i.group.kind,
      'focus:tensor',
    )
  } else if (scope === 'tensor') {
    add('page', mapping, i.location ?? i.state, 'focus:data', true)
    add(
      'tensor',
      i.scalar ? `L${t.layer} · ${i.kind.name}[${i.indices.join(',')}]` : group,
      i.bits === null
        ? '状态布局'
        : `BF16 · 0x${i.bits.toString(16).padStart(4, '0')} · ${i.usable ? '可用' : '布局试算'}`,
      'bits',
    )
    if (i.ref) add('block', `槽 ${i.linearSlot}`, `${i.ref.id} × ${c.block} + ${i.slot}`, 'manager', true)
  } else if (scope === 'network' && e.kind === 'handoff' && op?.kind === 'send') {
    add('sender', op?.source ?? '发送端', '源实例', 'focus:hardware', true)
    add('receiver', op?.target ?? '接收端', op ? bytes(op.bytes ?? 0) : '等待接收', 'detail')
  } else if (scope === 'network' && e.kind === 'collective') {
    add('die', `Rank ${t.rank} · KV 留在本地`, 'DP 0 · ' + p.rankCount + ' 个执行 Rank', 'focus:chip', true)
    if (op) add('moving', op.name, bytes(op.bytes ?? 0) + ' · 通信量估算', 'detail')
  } else {
    const action = rig.visible ? 'focus:chip' : 'rank:' + t.rank
    if (rig.visible && scope === 'chip' && op?.kind === 'h2d') {
      add('ram', 'B' + op.block + ' · 主机内存', bytes(op.bytes ?? 0) + ' / Rank', 'dram', true)
      add(
        'moving',
        `拷入显存 ${Math.floor((100 * (time - op.start)) / (op.end - op.start))}%`,
        'DRAM → HBM',
        'detail',
      )
      const dest = state.pages.find((pg) => pg.group === t.group && pg.block === op.block)
      if (dest) add('hbm', 'HBM · P' + dest.id, '已分配 · 等待交付', `block:${dest.block}:${dest.group}`)
      return result
    }
    if (scope !== 'chip') {
      add('ram', '主机内存', s.preview ? 'DRAM' : op?.source === 'DRAM' ? op.name : '主机缓存', 'dram', true)
      add(
        'drive',
        c.backend === 'Posix' ? 'NVMe · SSD' : c.backend,
        op?.kind === 'read' ? op.name : '存储后端',
        'ssd',
      )
    }
    add('die', `${system} · Rank ${t.rank}`, `${p.layersPerStage} 层 · TP ${c.tp}`, action, true)
    add(
      'hbm',
      'HBM',
      `${bytes(state.occupied * p.poolWidth)} / ${c.poolMiB} MiB · KV 池`,
      rig.visible ? 'focus:data' : 'pool',
    )
  }
  return result
}

export function Labels({
  beat,
  overlay,
  j,
  rig,
  s,
  time,
}: {
  beat?: Beat
  overlay: RefObject<HTMLDivElement | null>
  j: Journey
  rig: Rig
  s: Selection
  time: number
}) {
  const active = beat && (rig.lens === beat.lens || rig.lens === 'overview') ? beat : undefined
  const linked = (at: SceneAnchor) =>
    active?.from === at ? 'from' : active?.to === at ? 'to' : active?.via === at ? 'via' : undefined
  const labels = rig.guide ? guideLabels(j, rig, s, active) : notes(j, rig, s, time)
  const next = j.tour.stops[j.sample.index + 1]
  if (j.touring && j.view.tour?.practice && next) {
    const { lens } = rig
    const at: SceneAnchor =
      lens === 'hardware' || lens === 'network' || lens === 'chip'
        ? 'die'
        : lens === 'model' || lens === 'attention'
          ? 'layer'
          : lens === 'groups'
            ? 'bucket'
            : lens === 'data' || lens === 'tensor'
              ? s.info.ref
                ? 'page'
                : 'block'
              : lens === 'execution'
                ? 'scheduler'
                : s.event.kind === 'entry'
                  ? 'token'
                  : s.info.ref
                    ? 'page'
                    : 'scheduler'
    const prompt = { at, label: next.action, value: '下一幕 →', action: 'advance' }
    // When a microscope occludes this anchor, the identical transport
    // action always remains available and keyboard accessible.
    labels.splice(0, labels.length, prompt, ...labels.filter((note) => note.at !== at).slice(0, 1))
  }
  return (
    <div ref={overlay} className="spatial-notes" data-guide={rig.guide ? rig.lens : undefined}>
      <svg aria-hidden="true">
        {labels.map((n, k) => (
          <g key={k} data-link={linked(n.at)}>
            <path />
            <circle r={3.3} />
          </g>
        ))}
      </svg>
      {labels.map((n, k) => (
        <button
          key={k}
          data-at={n.at}
          data-link={linked(n.at)}
          data-object={n.action}
          aria-pressed={rig.guide && n.action.startsWith('anchor:') ? rig.camera?.anchor === n.at : undefined}
          data-left={n.left ? 'y' : 'n'}
          onClick={() => rig.pick(n.action)}
        >
          <strong>{n.label}</strong>
          <small>{n.value}</small>
        </button>
      ))}
    </div>
  )
}

const ndc = new T.Vector3()
export function projectNotes(
  el: HTMLDivElement,
  world: Space,
  camera: T.Camera,
  width: number,
  height: number,
  home: boolean,
) {
  const svg = el.firstElementChild as SVGElement
  const compact = width < 670
  const pad = compact ? 8 : 19
  const used: { x: number; y: number; w: number; h: number }[] = []
  for (let k = 1; k < el.children.length; k++) {
    const item = el.children[k] as HTMLElement,
      group = svg.children[k - 1] as SVGGElement
    const pos = world.anchors[item.dataset.at as SceneAnchor]
    ndc.copy(pos).project(camera)
    const x = ((1 + ndc.x) * width) / 2,
      y = ((1 - ndc.y) * height) / 2
    let visible = x > 3 && x < width - 3 && y > 2 && y < height - 2 && ndc.z < 1 && ndc.z > -1
    if (visible && !home && world.hidden(pos, camera)) visible = false
    const left = item.dataset.left === 'y'
    const w = item.offsetWidth,
      h = item.offsetHeight
    const bx = left ? pad : width - pad - w
    const lift = compact ? Math.min(61, height * 0.112) : height * 0.136
    // Route the storage leads above and below the chassis rather than crossing
    // the host-to-card transfer in the centre.
    const dock = el.dataset.guide === 'hardware' ? (item.dataset.at === 'hbm' ? 0.82 : 0.18) : undefined
    const centre = dock ? height * dock : y
    const ideal = Math.max(pad, Math.min(height - pad - h, centre - (home ? h / 2 : lift)))
    let by = ideal
    for (let tries = 0; tries < 7; tries++) {
      const collision = used.find(
        (r) => bx < r.x + r.w + 3 && bx + w + 3 > r.x && by + h + 2 > r.y && by < r.y + r.h + 2,
      )
      if (!collision) break
      if (tries === 6) visible = false
      by =
        collision.y + collision.h + 3 + h + pad <= height
          ? collision.y + collision.h + 3
          : collision.y - h - 3
    }
    if (by < 0 || by + h > height || (!home && bx < x && x < bx + w && y > by && y < by + h)) visible = false
    item.style.visibility = group.style.visibility = visible ? 'visible' : 'hidden'
    if (!visible) continue
    used.push({ x: bx, y: by, w, h })
    item.style.transform = `translate3d(${Math.round(bx)}px,${Math.round(by)}px,0)`
    const ex = left ? bx + w + 3 : bx - 3,
      ey = by + h * 0.5
    const dot = group.lastElementChild!
    dot.setAttribute('cx', String(x))
    dot.setAttribute('cy', String(y))
    group.firstElementChild!.setAttribute('d', `M ${x} ${y} L ${ex + (x - ex) * 0.24} ${ey} H ${ex}`)
  }
}
