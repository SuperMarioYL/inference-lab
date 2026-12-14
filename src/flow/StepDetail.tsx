import { ArrowRight, Crosshair } from 'lucide-react'
import { bytes, fmt } from '../atlas/address'
import { headIndex } from './numerics'
import { replayKeys } from './inspect'
import { progress, spanName } from './access'
import { ms, type Kind } from './trace'
import type { Journey } from './useJourney'

const questions: Partial<Record<Kind, string>> = {
  boot: '一张卡上能分配多少页？',
  entry: '收到什么输入？',
  queue: '预算分给了谁？',
  lookup: '可以跳过多少计算？',
  allocate: '这次分配了哪些页？',
  dispatch: '下发的是地址还是数据？',
  wait: '为什么还不能计算？',
  receive: '完成回执是否有效？',
  resume: '下一轮从哪里开始？',
  prefill: '读哪些历史，写哪些槽？',
  collective: '跨卡的是什么数据？',
  save: '哪些页满足写回条件？',
  first: '首个输出何时变成输入？',
  sample: '末行如何选出 ID？',
  draft: '哪些草稿能推进生成进度？',
  preempt: '为什么要收回其他请求的页？',
  decode: '新位置怎样使用历史？',
  output: '哪个 ID 会回到引擎？',
  finish: '输出和回收同时结束吗？',
  drain: '谁还持有这些页？',
  release: '请求完成后留下了什么？',
  reject: '哪个条件没有满足？',
}
export function question(j: Journey) {
  if (j.event.kind === 'output' && j.event.state.generated.length === j.trace.scenario.output)
    return '最后一个 ID 还需要写 KV 吗？'
  if (j.event.kind === 'queue' && j.event.state.round === 1) return '第一轮先查什么？'
  return questions[j.event.kind] ?? '当前决策'
}

function DirectProgress({ j }: { j: Journey }) {
  const { time, event: e, ops, info: i } = j
  const now = ops.findIndex((op) => op.start <= time && time < op.end)
  const all =
    ops.length <= 7 ? ops : ops.filter((op, k) => op.block === i.block || k === now || k === ops.length - 1)
  const selected = ops.filter((op) => op.block === i.block)
  const dest = selected.find((op) => op.kind === 'h2d')
  const current = ops[now]
  const left = dest && dest.end <= time ? e.end - time : 0
  return (
    <section className="io-strip">
      <div className="inline-spread">
        <b>
          Rank {j.target.rank} · {current ? current.name : '提交加载'}
        </b>
        <code>
          {ms(time - e.at)} / {ms(e.end - e.at)}
        </code>
      </div>
      <div className="io-sequence">
        {all.map((op) => (
          <button
            key={op.id}
            aria-current={op === current ? 'step' : undefined}
            data-finished={time >= op.end}
            aria-label={'定位 ' + op.name}
            title={ms(op.start) + ' – ' + ms(op.end)}
            onClick={() => j.pick('moment:' + (op.start + op.end) / 2)}
          >
            B{op.block} {op.kind === 'read' ? '读取' : '拷入'}
            <i style={{ width: 100 * progress(op, time) + '%' }} />
          </button>
        ))}
      </div>
      {dest ? (
        <small>
          选中 B{i.block} ·{' '}
          {selected.some((op) => op.kind === 'read')
            ? '后端读 ' + bytes(selected.find((op) => op.kind === 'read')?.bytes ?? 0)
            : '后端读 0 B'}{' '}
          · H2D {bytes(dest.bytes ?? 0)} / Rank。
          {left > 0
            ? '该页已拷入，还要等 ' + ms(left) + ' 才有整批回执。'
            : '点上方片段只移动时间，保持观察位置。'}
        </small>
      ) : (
        <small>此批不搬运 B{i.block}。点片段检查其他块的进度。</small>
      )}
    </section>
  )
}

export function StepDetail({ j }: { j: Journey }) {
  const { trace: r, event: e, info: i, target: t } = j
  const s = e.state,
    c = r.scenario,
    p = r.plan
  const name = 'B' + i.block
  if (e.kind === 'wait') return <DirectProgress j={j} />
  if (e.kind === 'boot' && p.parts[1]?.name === 'V' && p.groups.length === 1)
    return (
      <p className="selected-note">
        每 Rank 有 {p.heads} 个 KV 头，每页 {c.block} 个位置。{p.layersPerStage} 层 × K/V 两份 × {c.block} ×{' '}
        {p.heads} × {p.parts[0].width} × 2 B = {bytes(p.poolWidth)}。
      </p>
    )
  if (e.kind === 'queue' && s.scheduled) {
    const start = s.transferring.length ? r.prefix.local + r.prefix.credit : s.processed
    const b = Math.floor(start / c.block)
    const ref = s.pages.find((pg) => pg.block === b && pg.group === t.group)
    const label = s.generated.length ? '输入 ID ' + s.generated.at(-1) + ' · ' : ''
    return (
      <p className="selected-note">
        {label}本轮从 #{start + 1} 开始。B{b}{' '}
        {ref
          ? '沿用 P' + ref.id + '，从偏移 ' + (start % c.block) + ' 开始写。'
          : '尚无映射，必须先申请目标页。'}
      </p>
    )
  }
  if (e.kind === 'entry')
    return (
      <p className="selected-note">
        #{t.token + 1} 是输入序号，ID 为 {r.input[t.token]}。索引 {t.token} = {i.block} × {c.block} +{' '}
        {i.slot}，落在 {name}。
      </p>
    )
  if (e.kind === 'lookup' && s.engine !== 'D') {
    const key = replayKeys(r, t)
    const full = (i.block + 1) * c.block <= r.input.length
    return (
      <p className="selected-note">
        {name} · {i.source}。
        {!full
          ? '尾块不生成可复用的完整键。'
          : key
            ? `父键 ${key.parent.slice(0, 8)} → 当前键 ${key.request.slice(0, 8)}。`
            : '依赖本块与此前的完整输入。'}
        {i.source === 'DRAM'
          ? '主机缓存已有 KV，设备页仍待分配。'
          : i.source === c.backend
            ? '后端有对象，仍需读取。'
            : ''}
      </p>
    )
  }
  if (e.kind === 'dispatch') {
    const key = replayKeys(r, t)
    if (!s.transferring.includes(i.block) || !i.ref)
      return <p className="selected-note">{name} 不在本次加载范围内。</p>
    return (
      <p className="selected-note">
        {name} · Rank {t.rank} · {key ? '存储键 ' + key.rank.slice(0, 10) + '… → ' : ''}P{i.ref.id}。
        {c.strategy === 'Direct' && p.parts[0]?.name === 'K' && (
          <>
            每块每 Rank 的 {p.layersPerStage * (c.packing === 'fused' ? 1 : p.parts.length)} 个设备段由
            Worker 解析，提交给 Store。
          </>
        )}
      </p>
    )
  }
  if (e.kind === 'allocate' && i.ref) {
    return (
      <p className="selected-note">
        {name} → P{i.ref.id} · {s.lastGrant.includes(i.ref.id) ? '本轮新分配' : '沿用已有页'}。
        {i.scalar && (
          <>
            位置 #{t.token + 1} 的槽号为 {i.ref.id} × {c.block} + {i.slot} = {i.linearSlot}。
          </>
        )}
      </p>
    )
  }
  if (e.kind === 'receive' && s.engine !== 'D')
    return (
      <p className="selected-note">
        {name} · {i.state}。
        {s.failed
          ? '收到 invalid_block_ids = [' + s.invalid.join(', ') + ']。回退到首个无效块之前。'
          : '有效交付 ' +
            bytes(r.prefix.sources.filter((v) => v === 'SSD' || v === 'DRAM').length * p.objectBytes) +
            ' / Rank。'}
      </p>
    )
  if (e.kind === 'resume')
    return (
      <p className="selected-note">
        下一次 Prefill 从 #{s.ready + 1} 开始。
        {t.token < s.ready
          ? '#' + (t.token + 1) + ' 不再生成 Q，但后续查询仍可能读取它的 K/V。'
          : '#' + (t.token + 1) + ' 需要在前向中重新构建。'}
      </p>
    )
  if (e.kind === 'save' || e.kind === 'drain' || e.kind === 'finish') {
    const pending = j.saving
    if (pending)
      return (
        <section className="io-strip">
          <b>{pending.summary}</b>
          <div className="save-fill">
            <i style={{ width: 100 * pending.progress + '%' }} />
          </div>
          <small>
            {pending.op.block === i.block ? name + ' 正在写回。' : name + ' 不在当前写回数据中。'}
            {i.ref ? 'P' + i.ref.id + ' 仍由 R17 持有。' : ''}当前链路按 {p.rankCount} 个 Rank 合计{' '}
            {bytes(pending.op.bytes ?? 0)}。
          </small>
        </section>
      )
  }
  if (e.kind === 'release' && i.returned)
    return (
      <p className="selected-note">
        {name} → P{i.returned.id}@{i.returned.generation} · R17 引用 1 → 0。
        {s.invalid.includes(i.returned.id)
          ? '该页没有通过加载校验。'
          : s.written.includes(i.block)
            ? '这一块已写回。'
            : (i.block + 1) * c.block <= s.ready
              ? '这是完整块，归还后可以保留 APC 键。'
              : '该尾块尚未封闭，不能按整块复用。'}
      </p>
    )
  if (e.kind === 'collective' && i.ref && c.tp > 1)
    return (
      <p className="selected-note">
        Rank {t.rank} 的本地 H{t.head} 对应全局 H{headIndex(p, c, t.rank, t.head)}。{name} 仍映射到本 Rank
        的 P{i.ref.id}，不会随归约搬到另一张卡。
      </p>
    )
  return null
}

export function ForwardDetail({ j }: { j: Journey }) {
  const { access: a, trace: r, target: t, info: i, writes, attention: row, event: e } = j
  if (!e.work || !row) return null
  const [from, to] = e.work
  const w = j.write
  const masked = !Number.isFinite(row.score)
  return (
    <div className="forward-detail">
      <div className="inline-spread">
        <b>
          L{t.layer} · 全局 H{i.globalHead}
        </b>
        <code>Q{spanName(from, to)}</code>
      </div>
      <p>
        {a
          ? (a.created
              ? '本轮为 #' + (t.token + 1) + ' 新建 K/V。'
              : '历史 #' +
                (t.token + 1) +
                ' · P' +
                a.binding.id +
                ' 的槽 ' +
                i.linearSlot +
                ' 保持不动。') +
            (r.scenario.sparse < 100
              ? '稀疏筛选后再决定是否读取。'
              : '本轮有 ' + a.candidates + ' 行查询使用它。')
          : '选中位置不在本轮可见范围。'}
      </p>
      {w && (
        <p>
          本轮写 B{w.ref.block} → P{w.ref.id}，页内偏移 {w.from}–{w.to - 1}。
          {writes.length > 1 ? '本轮还涉及其他页。' : ''}
        </p>
      )}
      <p className="mono-callout">
        Q{t.query + 1} × K{t.token + 1} · {masked ? '权重为 0' : `α = ${row.weight.toFixed(7)}`}
        <br />
        {r.plan.parts[1]?.name === 'V' ? 'V' : '值'}[{t.dim}] = {fmt(row.values[t.token])}　贡献{' '}
        {row.contributions[t.token].toFixed(7)}
        <br />
        O[{t.dim}] = {row.contributions[t.token].toFixed(7)} ＋{' '}
        {(row.result - row.contributions[t.token]).toFixed(7)}
        <br />
        计入其余列后为 {row.result.toFixed(7)}
      </p>
      <button className="jump-object" onClick={() => j.drill('attention')}>
        哪些查询使用它？ <ArrowRight />
      </button>
      <button className="explain-link" onClick={() => j.drill('tensor')}>
        定位到 L{t.layer} · {i.kind.name} · H{t.head} <Crosshair />
      </button>
    </div>
  )
}

export function ReadoutDetail({ j }: { j: Journey }) {
  const pick = j.sampled
  if (!pick) return null
  const winner = pick.candidates[0]
  const previous = j.trace.events.findLast(
    (e) => e.id < j.event.id && e.work && e.work[1] === pick.coords.query + 1,
  )
  const { layer, head, dim, query } = pick.coords
  return (
    <section className="control-stack">
      {pick.channel !== null ? (
        <p className="selected-note">
          教学投影固定读取 L{layer} · 全局 H{head} · Q{query + 1} 的输出通道 {dim}，取值{' '}
          {pick.channel.toFixed(7)}。切换观察头不会改变采样。
        </p>
      ) : (
        <small>此模型使用专用布局，仅作合成词表演示。</small>
      )}
      {pick.candidates.slice(0, 4).map((item, k) => (
        <div className={'probability-row' + (!k ? ' chosen' : '')} key={item.id}>
          <code>ID {item.id}</code>
          <i>
            <u style={{ width: (item.probability / winner.probability) * 100 + '%' }} />
          </i>
          <span>{item.value.toFixed(5)}</span>
          <strong>{(item.probability * 100).toFixed(2)}%</strong>
        </div>
      ))}
      <small>显示前 4 个候选的 logit 与概率。分母涵盖全部 16 个候选，采用贪心选择。</small>
      {pick.channel !== null && (
        <details>
          <summary>展开 ID {pick.id} 的投影</summary>
          <p className="mono-callout">
            {winner.bias.toFixed(6)} + ({winner.scale.toFixed(6)}) × ({pick.channel.toFixed(7)} − 1.5) ={' '}
            {winner.value.toFixed(6)}
          </p>
          <small>固定系数的一维演算。偏置取决于末行输入 ID 和位置，未训练语言模型权重。</small>
        </details>
      )}
      {previous && pick.channel !== null && (
        <button className="jump-object" onClick={() => j.inspectReadout(previous, pick)}>
          回看 Q{query + 1} 如何读取 #{j.target.token + 1} <ArrowRight />
        </button>
      )}
    </section>
  )
}
