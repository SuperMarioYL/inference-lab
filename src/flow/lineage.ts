import { bytes } from '../atlas/address'
import { pageKey } from './resources'
import { readSpan, spanName } from './access'
import { involvesRank, ms, type ExecutionEvent, type Focus, type RequestTrace } from './trace'
import type { Target } from './inspect'

export interface Stop {
  event: ExecutionEvent
  time: number
  title: string
  detail: string
  focus: Focus
  task?: number
  query?: number
}

/** Follow a logical position across distinct allocations. One entry per
 * actual forward range, never an entry for a Q row skipped by caching. */
export function objectHistory(trace: RequestTrace, t: Target) {
  const stops: Stop[] = []
  const { plan, scenario: c, prefix } = trace
  const group = plan.groups[t.group]
  const block = Math.floor(t.token / c.block),
    slot = t.token % c.block
  const seen = new Set<number>()
  const name = 'B' + block
  const scalar = group.kind === 'FA' || group.kind === 'SWA'
  const prompt = t.token < c.input.length
  let previous: string | null = null,
    retained: string | null = null
  let usable = false
  for (const e of trace.events) {
    function add(
      title: string,
      detail: string,
      focus: Focus,
      extra: Partial<Pick<Stop, 'time' | 'task' | 'query'>> = {},
    ) {
      stops.push({ event: e, time: e.at, title, detail, focus, ...extra })
    }
    const state = e.state
    if (e.kind === 'entry' && prompt)
      add(
        '进入请求',
        `输入 ID ${trace.input[t.token]}。零基索引 ${t.token} = ${block} × ${c.block} + ${slot}，对应 ${name} 内偏移 ${slot}。`,
        'engine',
      )
    if (prompt && e.kind === 'lookup' && state.engine !== 'D') {
      const source = prefix.sources[block]
      if (source)
        add(
          '查询 ' + name,
          {
            HBM: '本地已有完整块，沿用前缀。',
            DRAM: 'UCM 外部匹配，主机槽已就绪。无需发起后端数据读取。',
            SSD: 'UCM 外部匹配，仍需从 ' + c.backend + ' 读取数据。',
            compute: '没有外部复用额度，等待本地计算。',
          }[source],
          'pool',
        )
    }
    if (
      e.kind === 'lookup' &&
      state.engine === 'D' &&
      state.status === 'D 端重新查询' &&
      block < Math.floor((c.input.length - 1) / c.block)
    )
      add('D 端重新查询 ' + name, 'D 端只复用共享命名空间中已发布的完整对象。', 'pool')
    if (!prompt && (e.kind === 'first' || e.kind === 'output')) {
      const output = t.token - trace.input.length
      const previous = trace.events[e.id - 1].state.generated.length
      if (output >= previous && output < state.generated.length)
        add('生成 ID ' + state.generated[output], '结果从输出队列送回调度器，作为后续计算的输入。', 'logits')
    }
    const binding = state.pages.find((p) => p.group === t.group && p.block === block)
    const key = binding ? pageKey(binding, t.rank) : null
    const source = state.senderPages.find((p) => p.group === t.group && p.block === block)
    if (retained && !source) {
      add('P 端归还引用', retained + ' 的交接与写回已结束。', 'fleet')
      retained = null
    }
    if (previous && previous !== key) {
      if (source && pageKey(source, t.rank) === previous) {
        retained = previous
        add('P 端继续持有', previous + ' 等待交接结束，D 端另行分配。', 'fleet')
      } else {
        const retired = e.kind === 'release'
        const full = (block + 1) * c.block <= state.ready
        const effect = retired
          ? full
            ? '该请求的页引用归零。完整缓存页可被再次命中或淘汰。'
            : '本请求不再持有该页。未封闭的尾部不能按整块复用。'
          : '当前组撤下这条映射，页号后续可重新分配。'
        add('解除映射', previous + ' · ' + effect, 'pool')
      }
      usable = false
    }
    if (binding && key !== previous) {
      add(
        '绑定到 P' + binding.id,
        `${key}　·　G${t.group}　·　${scalar ? '槽 ' + (binding.id * c.block + slot) : '状态页'}`,
        'pool',
      )
    }
    previous = key
    if (e.kind === 'dispatch' && binding && state.transferring.includes(block))
      add('传递加载元数据', `${name} 的外部键与 P${binding.id} 配对。此时还没有提交数据搬运。`, 'engine')
    if (e.kind === 'wait' && binding && state.transferring.includes(block))
      add('等待整批交付', `记账 ${state.accounted}，有效 ${state.ready}。R17 本轮前向 0 个位置。`, 'transfer')
    for (const id of e.tasks) {
      if (seen.has(id)) continue
      seen.add(id)
      const task = trace.tasks[id]
      if (
        task.block !== block ||
        !involvesRank(task, t.rank) ||
        (task.layer !== undefined && task.layer !== t.layer)
      )
        continue
      if (!task.source || !task.target) continue
      const units = task.rank === undefined ? '（执行组合计）' : ' / R' + t.rank
      add(
        task.source + ' → ' + task.target,
        `${task.name} · ${bytes(task.bytes ?? 0)}${units} · ${ms(task.start)}–${ms(task.end)}`,
        'transfer',
        { task: id, time: task.start },
      )
      if (
        task.kind === 'h2d' &&
        e.kind === 'wait' &&
        task.end < e.end - 1e-6 &&
        task.name.startsWith(name + ' ')
      ) {
        add('已拷入，仍不可读', `${name} 的复制已结束。其余传输仍在进行，必须等整批回执。`, 'transfer', {
          time: task.end,
        })
      }
    }
    if (e.kind === 'handoff' && state.engine === 'D' && binding) add('跨实例交接', e.reason, 'fleet')
    if (e.kind === 'receive' && binding && state.invalid.includes(binding.id))
      add('目标页无效', '完成集合已经包含 R17。该页的内容无效，不能作为历史读取。', 'pool')
    const ready = !!binding && t.token < state.ready && !state.invalid.includes(binding.id)
    if (ready && !usable)
      add(
        '位置可用',
        `第 ${t.token + 1} 个位置已在有效范围内。${scalar ? '查看 L' + t.layer + ' 的张量分量。' : '此处保存的是状态。'}`,
        'tensor',
      )
    usable = ready
    if (e.kind === 'resume' && ready && state.engine !== 'D' && scalar)
      add('恢复调度', `前 ${state.ready} 个位置已确认。保留该处 KV，跳过 Q${t.token + 1} 的前向。`, 'engine')
    const range = readSpan(trace, e, t)
    if (range) {
      const compute = e.tasks
        .map((id) => trace.tasks[id])
        .find((op) => op.kind === 'compute' && op.layer === t.layer)
      const caption = e.kind === 'decode' ? 'Decode' : 'Prefill'
      const last = range.end - 1
      const query = range.created ? t.token : range.start <= t.query && t.query < range.end ? t.query : last
      const verb = range.created ? (state.failed ? '重建' : '写入') : c.sparse < 100 ? '候选' : '读取'
      const access =
        c.sparse < 100 ? '掩码允许，仍需稀疏筛选' : trace.model.compressed ? '读取压缩缓存' : '读取这行 K/V'
      add(
        `${caption} · ${verb} · 查询位置 ${query + 1}`,
        `Q${spanName(range.start, range.end)} ${access}。${range.created ? '本轮新算该位置。' : '沿用 P' + range.binding.id + ' 的槽 ' + (range.binding.id * c.block + slot) + '。'}`,
        'attention',
        { query, time: compute?.start ?? e.at },
      )
    }
    if (
      e.kind === 'save' &&
      binding &&
      e.tasks.some((id) => trace.tasks[id].kind === 'write' && trace.tasks[id].block === block)
    )
      add('提交保存 ' + name, '只提交已封闭的完整块。文件尚未发布。', 'transfer')
    if (e.kind === 'finish' && binding)
      add('生成结束', `返回 ${state.generated.length} 个结果，当前实例仍持有 P${binding.id}。`, 'engine')
    if (e.kind === 'drain' && binding) {
      const pending = Array.from(
        new Set(
          e.tasks
            .map((id) => trace.tasks[id])
            .filter((t) => t.kind === 'write')
            .map((t) => t.block!),
        ),
      )
      if (pending.length) {
        const role = pending.includes(block) ? '本块仍在写回。' : name + ' 未参与这次写回，仍随请求持有。'
        add(
          '等待保存完成',
          `${role}等待 ${pending
            .slice(0, 4)
            .map((b) => 'B' + b)
            .join('、')} 的保存回执。`,
          'transfer',
        )
      }
    }
  }
  return stops.sort((a, b) => a.time - b.time)
}
