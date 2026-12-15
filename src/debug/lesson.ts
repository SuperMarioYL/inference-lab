import { bytes, bf16Bits, hex } from '../atlas/address'
import { dot, rotate } from '../sim/math'
import { inspectTarget, type Target } from '../flow/inspect'
import { readSpan, spanName } from '../flow/access'
import { headIndex, representative, type Linear } from '../flow/numerics'
import type { RequestTrace } from '../flow/trace'
import type excerpts from './excerpts.json'
import type { WalkStep } from './steps'
import { operations } from './steps'

export type SourceId = keyof typeof excerpts.snippets
export const numberText = (x: number, digits = 6) =>
  !Number.isFinite(x)
    ? '−∞'
    : digits >= 5 && x !== 0 && Math.abs(x) < 10 ** -digits
      ? x.toExponential(3)
      : String(+x.toFixed(digits))
export const vectorText = (values: ArrayLike<number>, count = 3) =>
  '[' +
  Array.from(values)
    .slice(0, count)
    .map((n) => numberText(n, 4))
    .join(', ') +
  (values.length > count ? ' …' : '') +
  ']'
export const homeName = (name?: string) =>
  name === 'HBM'
    ? '显存'
    : name === 'DRAM'
      ? '主机内存'
      : name === 'SSD' || name === 'Posix'
        ? '后端存储'
        : (name ?? '设备')
export type Binding = [symbol: string, label: string, value: string | number]
export type Lesson = {
  title: string
  summary: string
  formula: string
  result: string
  next: string
  sources: SourceId[]
  variables: Binding[]
  product?: Linear
  vector?: number[]
  index?: number
}
export type Probe = { d: number; part: number; branch: number; expert: number }
export function initialProbe(r: RequestTrace, step: WalkStep, t: Target, branch = 0): Probe {
  const d =
    step.op === 'sample'
      ? r.readouts[0].id - 300
      : ['store', 'qkv', 'rope', 'sum'].includes(step.op)
        ? t.dim
        : 0
  return { part: step.op === 'store' ? t.part : 0, d, branch, expert: 0 }
}
export function layerData(r: RequestTrace, step: WalkStep, t: Target, branch: number) {
  const e = step.event
  if (!e.work || step.query === undefined || ['prefill', 'decode'].includes(step.op)) return
  const query = step.query
  const head = headIndex(r.plan, r.scenario, t.rank, t.head)
  const source = inspectTarget(r, e, t)
  const write = inspectTarget(r, e, { ...t, token: query })
  const own = r.model.projections(query, t.layer, head, branch)
  const row = r.model.row({ ...t, query, head }, true, 1, branch)
  const reading = readSpan(r, e, t)
  const inRange = !!reading && query >= reading.start && query < reading.end
  const used = inRange && Number.isFinite(row.score)
  const forward = r.model.forward(query, t.layer)
  return { own, write, source, row, used, inRange, query, head, forward }
}
export type LayerData = NonNullable<ReturnType<typeof layerData>>
const n = numberText
function multiplication(m: Linear, d: number) {
  const i = d % m.output.length
  return {
    product: m,
    vector: m.output,
    index: i,
    formula: `第 ${i + 1} 行 · ${m.input.length} 项乘积相加`,
    result: `第 ${i + 1} 项 = ${n(m.output[i])}`,
  }
}
function normalize(x: number[], output: number[], d: number) {
  const mean = dot(x, x) / x.length
  return {
    vector: output,
    index: d,
    formula: `${n(x[d])} ÷ √(${n(mean)} + 0.000001)`,
    result: `第 ${d + 1} 项 = ${n(output[d])}`,
  }
}

/** Bind the current row to both the arithmetic surface and the code excerpt.
 * Output indices never change the computation being explained. */
export function mathLesson(
  r: RequestTrace,
  step: WalkStep,
  t: Target,
  data: LayerData,
  probe: Probe,
): Lesson {
  const { own, write, source, row, query, used, forward: f } = data
  const { scenario: c, model } = r
  const pos = query + 1,
    key = t.token + 1,
    layer = t.layer,
    d = probe.d % 8
  const expert = f.experts[probe.expert] ?? f.experts[0]
  const compressed = model.compressed
  const parts = r.plan.parts
  const index = probe.part % (parts.length + 1)
  const part = index ? parts[index - 1].name : 'Q'
  const projection = index ? own.kv[index - 1] : own.q
  const slot = write.linearSlot,
    page = write.ref?.id
  const attention: SourceId = compressed
    ? step.event.kind === 'decode'
      ? 'latentDecode'
      : 'latentRead'
    : 'attention'
  const qkv: SourceId = compressed ? 'compress' : 'qkv'
  const layerImpl: SourceId = compressed ? 'deepLayer' : 'norm'
  const base = {
    title: operations[step.op],
    summary: '',
    formula: '',
    result: '',
    next: '',
    sources: [layerImpl] as SourceId[],
    variables: [] as Binding[],
  }
  const x: Binding = ['hidden_states', '层输入', vectorText(own.embedding)]
  const q: Binding = ['q', '查询向量', vectorText(row.qPrime)]
  const shape = compressed
    ? parts.length === 3
      ? '压缩表示、位置分量与索引'
      : '压缩向量和位置分量'
    : '键 K 和值 V'
  const history: Binding[] = [
    q,
    [
      compressed ? 'kv_cache' : 'block_table',
      '历史页',
      source.ref ? 'P' + source.ref.id + ' · 偏移 ' + source.slot : '无映射',
    ],
  ]
  const noRead =
    key > pos
      ? '它位于当前查询之后，属于未来位置。'
      : !source.visible && source.group.kind === 'SWA'
        ? `窗口只看最近 ${source.group.window} 个位置。#${pos} 能看见 #${Math.max(1, pos + 1 - source.group.window)}–${pos}，所以跳过 #${key}。`
        : !data.inRange
          ? '该层的块表没有覆盖这个位置。'
          : '这个位置没有通过本次稀疏筛选。'
  switch (step.op) {
    case 'slot':
      return {
        ...base,
        title: `#${pos} 要写到显存的哪一格？`,
        summary: `先从位置减 1 得到下标，再用每块的容量找块号和块内偏移。`,
        formula: `${query} ÷ ${c.block} = ${write.block} 余 ${write.slot}\n${page} × ${c.block} + ${write.slot} = ${slot}`,
        result: `P${page} 第 ${write.slot + 1} 格 · 槽 ${slot}`,
        next: '地址已经确定。等本层算出数据后，按这个槽号写入。',
        sources: ['slotMap', 'allocate'],
        variables: [
          ['local_positions', '下标', query],
          ['kv_block_size', '每块容量', c.block],
          ['block_indices', '逻辑块', write.block],
          ['block_numbers', '物理页', page!],
          ['block_offsets', '块内偏移', write.slot],
          ['slot_ids', '写入槽', slot!],
        ],
      }
    case 'embed':
      return {
        ...base,
        title: `把 #${pos} 的编号换成一行数字`,
        summary: '词元编号只负责查表。这一行的八个数才参与后面的计算。',
        formula: `E[${r.tokens[query]}][${d}] = sin(${r.tokens[query] + 1} × ${d + 1} × 0.718)`,
        result: `输入第 ${d + 1} 项 = ${n(f.x[d])}`,
        next: '送去归一化，同时保留原向量，稍后加回来。',
        sources: ['embed'],
        variables: [['input_ids', '词元 ID', r.tokens[query]], x],
        vector: f.x,
        index: d,
      }
    case 'norm':
    case 'ffnNorm': {
      const before = step.op === 'norm'
      const input = before ? f.x : f.residual,
        output = before ? own.input : f.normalized
      return {
        ...base,
        title: before ? '让八个数使用同一个尺度' : '进入前馈网络前再统一尺度',
        summary: '每一项平方，求八项平均值。加上很小的常数防止除零，开根号后用它除每一项。',
        ...normalize(input, output, d),
        next: before ? '把归一化结果送入不同的投影矩阵。' : '同一向量分给门控和特征两条路径。',
        sources: [before ? layerImpl : 'residual'],
        variables: [
          ['hidden_states', '归一化结果', vectorText(output)],
          ['residual', '保留的输入', vectorText(input)],
        ],
      }
    }
    case 'qkv':
      return {
        ...base,
        title: compressed ? '生成查询、压缩表示和位置分量' : '同一行输入，算出三种用途的向量',
        summary: compressed
          ? '查询用于检索和比较。缓存保存压缩表示，使用时才展开内容。'
          : 'Q 用来找相关位置，K 供查询比较，V 提供要混合的内容。每一行权重都和同一份输入做点积。',
        ...multiplication(projection, probe.d),
        next:
          index === 0
            ? 'Q 只供本轮查询使用，随后加入位置信息。'
            : part === 'V'
              ? 'V 保持原值，转换精度后写入缓存。'
              : part === 'Indexer'
                ? '索引向量供后续查询选择历史位置。'
                : part === 'Latent'
                  ? '把共享压缩向量存入本层缓存。'
                  : '加入位置信息后写入缓存。',
        sources: [qkv, ...(parts.length > 2 ? (['indexer'] as const) : [])],
        variables: [
          ['hidden_states', '归一化输入', vectorText(own.input)],
          ['q', '原始 Q', vectorText(own.q.output)],
          ...own.kv.map<Binding>((v, i) => [
            compressed ? ['latent_cache', 'k_pe', 'indexer_op'][i] : ['k', 'v'][i],
            parts[i].name,
            vectorText(v.output),
          ]),
        ],
      }
    case 'rope': {
      const keySide = probe.part === 1
      const offset = !keySide && compressed ? 128 : 0
      const raw = keySide ? own.kv[compressed ? 1 : 0].output : own.q.output.slice(offset)
      const pair = probe.d % raw.length,
        a = pair - (pair % 2),
        theta = query / 10000 ** (a / raw.length)
      const out = keySide ? Array.from(own.cache.parts[compressed ? 1 : 0]) : own.query.slice(offset)
      const math =
        pair % 2
          ? `${n(raw[a])} × sin θ + ${n(raw[a + 1])} × cos θ`
          : `${n(raw[a])} × cos θ − ${n(raw[a + 1])} × sin θ`
      return {
        ...base,
        title: '让查询和键带上位置',
        summary: '把相邻两个数看成一个平面坐标。按所在位置旋转这对坐标，V 的内容不旋转。',
        formula: `θ = ${query} ÷ 10000^(${a}/${raw.length}) ≈ ${n(theta)}\n${math}`,
        result: `${keySide ? 'K（BF16）' : 'Q'} 第 ${pair + 1} 项 ≈ ${n(out[pair])}`,
        next: '查询留在本次计算中，缓存分量写入刚才找到的槽。',
        sources: [qkv],
        variables: [
          ['positions', '位置下标', query],
          [compressed ? 'q_pe' : 'q', '旋转后的查询', vectorText(own.query.slice(compressed ? 128 : 0))],
          [compressed ? 'k_pe' : 'k', '旋转后的键', vectorText(own.cache.parts[compressed ? 1 : 0])],
        ],
        vector: out,
        index: pair,
      }
    }
    case 'store': {
      const p = probe.part % parts.length,
        values = Array.from(own.cache.parts[p])
      const k = probe.d % values.length,
        word = bf16Bits(values[k])
      const before = own.kv[p].output
      const raw = p === (compressed ? 1 : 0) ? rotate(before, query)[k] : before[k]
      return {
        ...base,
        title: `把 #${pos} 的${shape}写入 P${page}`,
        summary: '每个数用两个字节保存。不同层有各自的缓存空间，槽号相同也不会覆盖其他层的数据。',
        formula: `${parts[p].name}[${k}] · ${n(raw, 8)}\n舍入为 BF16 · ${n(values[k], 8)}\n0x${hex(word, 4)} → ${hex(word & 255)} ${hex(word >> 8)}（小端）`,
        result: `L${layer} · P${page} · 第 ${write.slot + 1} 格`,
        next: '本轮可以在本层使用新值。等整轮提交后，后续查询也能读它。',
        sources: [
          compressed ? 'latentWrite' : 'cacheWrite',
          'slotMap',
          ...(parts.length > 2 ? (['indexer'] as const) : []),
        ],
        variables: [
          ['slot_mapping', '槽号', slot!],
          ...own.cache.parts.map<Binding>((v, i) => [
            compressed ? ['kv_c_normed', 'k_pe', 'indexer_op'][i] : ['key', 'value'][i],
            parts[i].name,
            vectorText(v),
          ]),
          [compressed ? 'kv_cache' : 'key_cache', '目标页', 'P' + page],
        ],
        vector: values,
        index: k,
      }
    }
    case 'index':
      return {
        ...base,
        title: '先筛选需要读取的历史位置',
        summary: compressed
          ? '用查询的前 128 项与已缓存的索引做点积排序。位置分量和压缩内容仍分开存放。'
          : '在允许访问的位置中，按分数保留指定比例。',
        formula: `保留比例 ${c.sparse}% · #${key} 分数 ${n(row.indexScores[t.token])}`,
        result: `保留 ${row.scores.filter(Number.isFinite).length} 个位置`,
        next: used ? `#${key} 入选，参与后续计算。` : noRead,
        sources: [compressed ? 'indexer' : attention],
        variables: [q, ['indexer_op', '入选位置数', row.scores.filter(Number.isFinite).length]],
      }
    case 'score':
      return {
        ...base,
        title: `#${pos} 怎样比较 #${key}？`,
        summary: used
          ? `把当前查询和${compressed ? '从压缩缓存展开的键' : '缓存中的键'}逐项相乘并求和，再按维度缩放。`
          : noRead,
        formula: used ? `${n(row.product)} ÷ √${row.width} ≈ ${n(row.score)}` : '排除该列，分数记为 −∞',
        result: used ? `第 ${key} 列分数 ${n(row.score)}` : '本轮不读这一列',
        next: '与本行所有可见位置一起归一化。',
        sources: [attention, qkv],
        variables: [
          ...history,
          ['softmax_scale', '缩放系数', n(1 / Math.sqrt(row.width))],
          ['key_cache', '选中的键', used ? vectorText(row.kPrime) : '不读取'],
        ],
      }
    case 'weight':
      return {
        ...base,
        title: '把分数换成加起来等于 1 的权重',
        summary: '每个分数减去本行最大值，取指数，再除以全部有效列的指数和。',
        formula: used ? `exp(${n(row.score)} − ${n(row.max)}) ÷ ${n(row.divisor)}` : '被排除的位置不参与分母',
        result: `#${key} 权重 = ${n(row.weight, 9)}`,
        next: '这个权重将乘到此位置的每个内容分量上。',
        sources: [attention],
        variables: [
          ...history,
          ['causal', '允许的最远位置', pos],
          ['softmax_scale', '缩放系数', n(1 / Math.sqrt(row.width))],
        ],
      }
    case 'sum':
      return {
        ...base,
        title: `#${key} 给当前结果贡献了多少？`,
        summary: used
          ? `从 P${source.ref!.id} 读出的第 ${row.dim + 1} 项是 ${n(row.values[t.token], 8)}。它乘以对应的权重，再和其他位置的贡献相加。`
          : noRead,
        formula: used
          ? `${n(row.weight, 9)} × ${n(row.values[t.token])} ≈ ${n(row.contributions[t.token], 9)}\n其余列合计 ${n(row.result - row.contributions[t.token], 9)}`
          : '这一列贡献为 0，其余有效列继续相加。',
        result: `第 ${row.dim + 1} 项 = ${n(row.result, 9)}`,
        next: '各查询头的结果拼接后，送入输出投影。',
        sources: [attention, qkv],
        variables: [
          ...history,
          ['value_cache', '该列内容', used ? n(row.values[t.token]) : '不读取'],
          ['output', '本头结果', vectorText(row.output)],
        ],
        vector: row.output,
        index: row.dim,
      }
    case 'project':
      return {
        ...base,
        title: `合并 ${f.heads.length} 个查询头`,
        summary: '把各头的向量依次拼起来，投影回八维。每个输出数都用到了所有头。',
        ...multiplication(f.projection, d),
        next: '送到残差加法，和最初保留的输入汇合。',
        sources: [compressed ? 'deepOutput' : qkv],
        variables: [
          ['attn_output', '拼接宽度', f.projection.input.length],
          ['output', '输出向量', vectorText(f.projection.output)],
        ],
      }
    case 'residual':
    case 'hidden': {
      const first = step.op === 'residual'
      const input = first ? f.x : f.residual,
        delta = first ? f.projection.output : f.ffn,
        out = first ? f.residual : f.hidden
      return {
        ...base,
        title: first ? '把输入加回来' : '得到这一层的输出',
        summary: first
          ? '原输入绕过注意力计算，在这里和新算出的变化相加。'
          : '将前馈结果加回保留的向量。这是传给下一层的向量，和留在显存里的缓存用途不同。',
        formula: `${n(input[d])} + (${n(delta[d])}) ≈ ${n(out[d])}`,
        result: `第 ${d + 1} 项 = ${n(out[d])}`,
        next: first
          ? '保留这次结果，同时送进前馈网络。'
          : layer !== representative(r.plan)
            ? '这是独立的层算例。生成时仍使用固定代表层。'
            : pos === r.input.length || step.event.kind === 'decode'
              ? '本例把代表层输出送入词表投影。'
              : '本例折叠其他层。此位置的缓存留给后续查询。',
        sources: ['residual'],
        variables: [
          ['hidden_states', '变化量', vectorText(delta)],
          ['residual', '保留向量', vectorText(input)],
        ],
        vector: out,
        index: d,
      }
    }
    case 'router':
      return {
        ...base,
        title: '把当前词元分给两个专家',
        summary: '教学路由器算出八个分数，选择最高的两个，并将它们的分数归一化。',
        ...multiplication(f.router!, d),
        result: f.experts.map((e) => '专家 ' + e.id + ' · ' + n(e.share * 100, 1) + '%').join('，'),
        next: '两个专家分别计算，再按权重合并。',
        sources: ['experts'],
        variables: [['router_logits', '路由分数', vectorText(f.router!.output)]],
      }
    case 'gate': {
      const up = probe.part === 1
      return {
        ...base,
        title: up ? '计算要传递的特征' : '计算每个特征的门控值',
        summary: '同一份归一化向量进入两个权重矩阵。一个提取特征，一个决定怎样调整特征。',
        ...multiplication(up ? expert.up : expert.gate, d),
        next: '两条路径在激活和逐项相乘时汇合。',
        sources: ['ffn'],
        variables: [
          ['x', '前馈输入', vectorText(f.normalized)],
          ['gate_up_proj', '两组输出', '8 + 8'],
        ],
      }
    }
    case 'activate': {
      const a = expert.gate.output[d]
      return {
        ...base,
        title: '用门控值调整每个特征',
        summary: '先用 SiLU 函数平滑门控向量，再分别乘上对应的特征。',
        formula: `${n(a)} ÷ (1 + exp(${n(-a)})) × ${n(expert.up.output[d])}`,
        result: `第 ${d + 1} 项 = ${n(expert.down.input[d])}`,
        next: '送入前馈网络的最后一次投影。',
        sources: ['ffn'],
        variables: [
          ['act_fn', '激活后', vectorText(expert.activated)],
          ['x', '逐项乘积', vectorText(expert.down.input)],
        ],
        vector: expert.down.input,
        index: d,
      }
    }
    case 'down':
      return {
        ...base,
        title: '把特征投影回残差通路',
        summary: f.router
          ? '分别计算两个专家的输出，按路由权重加权求和。'
          : '把筛选过的特征乘以输出权重矩阵。',
        ...multiplication(expert.down, d),
        next: '加回第一次残差相加的结果。',
        sources: ['ffn'],
        variables: [
          ['x', '特征向量', vectorText(expert.down.input)],
          ['down_proj', '前馈输出', vectorText(f.ffn)],
        ],
      }
    default:
      throw Error('Unknown layer operation ' + step.op)
  }
}

export function transferFormula(r: RequestTrace) {
  const { plan: p, scenario: c } = r
  if (c.model === 'v4' || c.model === 'glm' || c.model === 'qwen')
    return '按专用缓存布局合计 ' + bytes(p.blockBytes)
  const width = p.parts.map((v) => v.width)
  const split = width[0] === width[1] ? '2 × ' + width[0] : '(' + width.join(' + ') + ')'
  return `${c.block} 个位置 × ${p.layersPerStage} 层 × ${p.heads} 个本地头\n× ${split} 个分量 × 2 字节\n= ${bytes(p.blockBytes)} / 卡`
}
export function systemLesson(r: RequestTrace, step: WalkStep, t: Target, probe: Probe): Lesson {
  const { event: e, op, task } = step
  const { state: s } = e
  const { scenario: c, plan: p, prefix: h } = r
  const store = c.strategy !== 'Off'
  const local = h.local
  const prompt = r.input.length
  const output = s.generated.length
  const request: Binding = ['request', '请求', 'R17']
  const gen: Binding = ['new_token_ids', '已返回的 ID', s.generated.join(' · ') || '尚未返回']
  const ready: Binding = ['num_computed_tokens', '已确认的位置数', s.ready]
  const pageIds = s.pages.filter((ref) => ref.group === t.group).map((ref) => ref.id)
  const pages: Binding = ['block_table', '当前页号', pageIds.join(' · ') || '尚未分配']
  const ops = e.tasks.map((id) => r.tasks[id])
  const status = inspectTarget(r, e, t)
  const generatedAt = e.kind === 'output' ? output - 1 : 0
  const pick = r.readouts[generatedAt]
  const base: Lesson = {
    title: operations[op],
    summary: e.reason,
    formula: '',
    result: s.status,
    next: e.effect,
    sources: ['runModel'],
    variables: [request],
  }
  switch (op) {
    case 'entry':
      return {
        ...base,
        title: `这 ${prompt} 个词元，哪些需要重新算？`,
        summary: '一句话会拆成有编号的小片段，叫作词元（token）。按位置分块后，我们就能查哪些结果已经保存。',
        formula: `${prompt} ÷ ${c.block} = ${Math.floor(prompt / c.block)} 余 ${prompt % c.block}`,
        result: `${Math.floor(prompt / c.block)} 个完整块${prompt % c.block ? '，另有 ' + (prompt % c.block) + ' 个位置' : ''}`,
        next: '请求进入等待队列。调度器先查有哪些结果已经保存。',
        sources: ['submitInput', 'enqueue'],
        variables: [request, ['prompt_text', '输入', prompt + ' 个词元'], ['queue', '返回队列', '等待首个结果']],
      }
    case 'queue':
      return {
        ...base,
        title: s.round === 1 ? '谁先算，能算多少？' : `第 ${s.round} 轮能处理多少个位置？`,
        summary: '调度器给每一轮设定上限。同一批请求共享这笔计算预算，未用完的部分可以留给其他请求。',
        formula:
          s.round === 1
            ? `每轮上限 ${c.budget} · 单次输入最多 ${c.chunk}`
            : `${c.budget} − ${s.scheduled} − ${s.used - s.scheduled} = ${c.budget - s.used}`,
        result: s.round === 1 ? '先查缓存，再分配本轮工作' : `R17 本轮处理 ${s.scheduled} 个位置`,
        next: s.round === 1 ? '查询从开头起有多少位置可以连续复用。' : '为新增位置检查或分配显存页。',
        sources: ['queue'],
        variables: [
          request,
          ['token_budget', '本轮总预算', c.budget],
          ['num_new_tokens', 'R17 已获额度', s.scheduled],
          ['long_prefill_token_threshold', '单次上限', c.chunk],
        ],
      }
    case 'lookup': {
      if (s.engine === 'D')
        return {
          ...base,
          title: '生成端重新查询完整块',
          formula: '只查已经发布的连续前缀',
          result: '生成端独立分配显存',
          sources: ['sharedHandoff', 'credit'],
        }
      return {
        ...base,
        title: '先查显存，再查外部缓存',
        summary: '只能连续地从头复用。中间一块缺失，就从这里开始计算，即使后面还有缓存。',
        formula: `${local} + ${h.credit} = ${local + h.credit}\n${prompt} − ${local + h.credit} = ${prompt - local - h.credit}`,
        result: `预计还要计算 ${prompt - local - h.credit} 个位置`,
        next: h.credit ? '外部匹配仍需搬运。先为这些块预留显存。' : '下一轮分批处理未复用的位置。',
        sources: store ? ['apc', 'credit'] : ['apc'],
        variables: [
          request,
          ['num_new_computed_tokens', '显存命中', local],
          ['external_hit_blocks', '外部匹配块数', h.queried / c.block],
          ['block_size', '每块容量', c.block],
          ['external_hit_tokens', '外部原始匹配', h.queried],
        ],
      }
    }
    case 'allocate':
      return {
        ...base,
        title: '给新数据留出显存空间',
        summary: '请求的逻辑块按输入顺序排列。显存里的页可以不连续，靠一张块表找到它们。',
        formula: `可用页 ${p.pages - 1} − 已占用 ${s.occupied} = ${p.pages - 1 - s.occupied}`,
        result: s.lastGrant.map((id) => 'P' + id).join('、') + ' 已预留',
        next: '预留空间还没有数据。等待从其他位置复制，或由模型写入。',
        sources: ['allocate', 'slotMap'],
        variables: [request, ['new_blocks', '新页号', s.lastGrant.join('、')], pages],
      }
    case 'dispatch':
      return {
        ...base,
        title: '先把地址交给执行进程',
        summary: '清单把每个外部缓存标识配到一个目标页。现在传递的是地址，缓存数据还没动。',
        formula: `${s.transferring.length} 块 × ${p.rankCount} 张卡`,
        result: `已确认 ${s.ready} 个位置`,
        next: c.strategy === 'Direct' ? '执行进程提交加载任务。' : '进入计算后按层预读。',
        sources: c.strategy === 'Direct' ? ['direct', 'start'] : ['dispatch', 'layer'],
        variables: [
          ['external_start', '从第几个块开始（零基）', local / c.block],
          ['num_external_blocks', '要加载的块', s.transferring.length],
          ['vllm_block_ids', '目标页表', pageIds.join(' · ')],
          ['block_size', '块长', c.block],
        ],
      }
    case 'wait':
      return {
        ...base,
        title: `找到了 ${s.accounted} 个，为什么还要等？`,
        summary: '找到缓存只说明有数据可取。等所有需要的设备都确认加载成功，请求才能继续。其他请求可以先算。',
        formula: `${s.accounted} − ${s.ready} = ${s.accounted - s.ready}`,
        result: `${s.ready} 个可用，${s.accounted - s.ready} 个等待交付`,
        next: '从主机内存或后端存储取回整块。',
        sources: ['schedule', 'start'],
        variables: [
          request,
          ['status', '调度状态', 'WAITING_FOR_REMOTE_KVS'],
          ['num_computed_tokens', '预记位置数', s.accounted],
        ],
      }
    case 'read':
    case 'h2d': {
      const io = task!
      return {
        ...base,
        title: `B${io.block} 从${homeName(io.source)}复制到${homeName(io.target)}`,
        summary:
          op === 'read'
            ? '这块没有主机副本，需要先从存储读入主机缓冲区。'
            : '整块一起搬运。源位置保留副本，显存中的目标位置仍要等整批确认。',
        formula: transferFormula(r),
        result: `每卡搬运 ${bytes(io.bytes!)} · ${n(io.end - io.start, 4)} ms`,
        next:
          op === 'read'
            ? '把主机缓冲中的数据送到对应的显存页。'
            : '继续等其他块和其他卡。本次复制结束不代表整批可用。',
        sources: ['start', 'direct', 'schedule'],
        variables: [
          ['request_id', '请求', 'R17'],
          [
            'vllm_block_ids',
            '当前块目标页',
            s.pages.find((x) => x.block === io.block && x.group === t.group)?.id ?? '无',
          ],
          ['task', '复制任务', io.id],
        ],
      }
    }
    case 'receive':
    case 'resume':
      return {
        ...base,
        title: s.failed
          ? '哪些缓存不能继续用？'
          : op === 'receive'
            ? '数据交付完成了吗？'
            : '确认可以跳过的计算',
        summary: s.failed
          ? '任务结束了，但收到无效页报告。必须撤回这些页对应的进度。'
          : '设备报告的完成状态和无效页都已检查。后续计算可以使用已确认的缓存。',
        formula: `${prompt} − ${s.ready} = ${prompt - s.ready}`,
        result: `可用 ${s.ready} 个位置${s.invalid.length ? ' · ' + s.invalid.length + ' 页无效' : ''}`,
        next:
          c.fault === 'abort'
            ? '按配置终止请求，归还页引用。'
            : s.engine === 'D' && c.handoff === 'peer'
              ? '生成端接收首个结果，继续生成。'
              : `下一批从 #${s.ready + 1} 算起。`,
        sources: s.failed
          ? ['invalid', 'load', 'resume']
          : s.engine === 'D'
            ? [c.handoff === 'peer' ? 'peerHandoff' : 'sharedHandoff']
            : c.strategy === 'Layerwise'
              ? ['layer']
              : op === 'receive'
                ? ['load', 'resume']
                : ['resume', 'load'],
        variables: [
          ['request_id', '请求号', 'R17'],
          request,
          ready,
          ['invalid_block_ids', '无效页', s.invalid.join('、') || '无'],
        ],
      }
    case 'preempt':
      return {
        ...base,
        title: '显存不足，谁先让出空间？',
        formula: '当前请求还需要新的物理页',
        result: '暂停 ' + e.evicted?.map((x) => 'R' + x).join('、'),
        next: '归还被暂停请求的页，之后从有效缓存重新开始。',
        sources: ['preempt', 'release'],
        variables: [
          ['request', '被暂停的请求', e.evicted?.join('、') || '—'],
          ['status', '新状态', 'PREEMPTED'],
        ],
      }
    case 'overlap':
    case 'layerLoad': {
      const l = op === 'layerLoad' ? 0 : t.layer
      const prev = ops.find((task) => task.kind === 'compute' && task.layer === l - 1)
      const end = Math.max(
        e.at,
        ...ops.filter((task) => task.kind === 'h2d' && task.layer === l).map((x) => x.end),
      )
      const wait = Math.max(0, end - (prev?.end ?? e.at))
      return {
        ...base,
        title: l ? `第 ${l + 1} 层能按时开始吗？` : '先等待第一层数据',
        summary: l
          ? '上一层计算时，执行进程已经在读这一层。只有读取比计算结束得晚，才会增加等待。'
          : '第一层前面没有计算可以和加载重叠。',
        formula: `max(0, ${n(end, 4)} − ${n(prev?.end ?? e.at, 4)}) ms`,
        result: `额外等待 ${n(wait, 4)} ms`,
        next: `L${l} 的分片就绪后，才允许这一层读取。`,
        sources: ['layer'],
        variables: [
          ['current_layer_id', '当前层', l],
          ['layer_name', '层名', 'L' + l],
          ['request_id', '请求', 'R17'],
        ],
      }
    }
    case 'prefill':
    case 'decode': {
      const [a, z] = e.work!
      const valid = !!readSpan(r, e, t) && !s.invalid.includes(status.ref?.id ?? -1)
      return {
        ...base,
        title:
          op === 'prefill'
            ? `这一轮计算 #${spanName(a, z)}`
            : `把上次生成的 ID ${s.generated.at(-1)} 送回模型`,
        summary:
          op === 'decode'
            ? '上轮只选出了编号。到这一轮，它才成为新的输入，产生自己的缓存。'
            : valid && t.token < a
              ? `#${t.token + 1} 本轮不重算。它提供已经保存的历史信息。`
              : '新位置一边查询已有的历史，一边产生自己的缓存。',
        formula: `${z} − ${a} = ${z - a} 个新位置`,
        result: `本轮提交后将覆盖前 ${z} 个位置`,
        next: `展开 #${step.query! + 1} 在 L${t.layer} 的计算过程。`,
        sources: ['runModel', 'slotMap'],
        variables: [
          ['block_tables', pages[1], pages[2]],
          ['slot_mappings', '本轮写入位置数', z - a],
          request,
        ],
      }
    }
    case 'collective':
      return {
        ...base,
        title: '各张卡交换了什么？',
        summary: '每张卡计算自己负责的部分。合并部分结果或分发专家输入时，历史缓存仍在原来的设备上。',
        formula: ops
          .filter((x) => x.collective)
          .map((x) => x.collective + ' · ' + bytes(x.bytes!))
          .join(' + '),
        result: '本轮各卡结果汇合',
        next: '确认本轮进度，随后处理下一批或生成结果。',
        sources: c.ep > 1 ? ['experts', 'tpReduce'] : ['tpReduce'],
        variables: [
          ['output_parallel', '协作设备', p.rankCount + ' 张'],
          ['output', '本轮覆盖', s.scheduled + ' 个位置'],
        ],
      }
    case 'save': {
      const chunks = ops.filter((x) => x.kind === 'write' && x.source === 'HBM' && x.start === e.at)
      return {
        ...base,
        title: `${chunks.map((x) => 'B' + x.block).join('、')} 填满了，开始保存`,
        summary: '每卡先把本地数据复制到主机，再由存储层发布完整对象。显存副本保留，下一批可以继续计算。',
        formula: transferFormula(r),
        result: `${chunks.length} 块 · 合计 ${bytes(chunks.reduce((sum, x) => sum + x.bytes!, 0))}`,
        next: '存储发布后其他请求才能复用。写回未结束时保留本请求的页引用。',
        sources: ['save', 'commit'],
        variables: [
          ['block_ids_by_request', '要保存的块', chunks.map((x) => 'B' + x.block).join('、')],
          ['task', '任务号', chunks.map((x) => x.id).join('、')],
        ],
      }
    }
    case 'sample':
      return {
        ...base,
        title: '最后一行怎样预测下一个词元？',
        summary: `L${pick.coords.layer} 的八维层输出先归一化，再分别与 16 个候选的权重做点积。这里用一个代表层解释完整模型的最后一步。`,
        ...multiplication(pick.projection, probe.d),
        next: '把候选分数转为概率。',
        sources: [r.model.compressed ? 'deepVocab' : 'vocab', 'sample'],
        variables: [
          ['hidden_states', '归一化层输出', vectorText(pick.projection.input)],
          ['logits', '16 个候选', vectorText(pick.projection.output)],
        ],
      }
    case 'choose': {
      const best = pick.candidates[0]
      return {
        ...base,
        title: '哪个候选的概率最高？',
        summary: '这次在候选编号之间分配概率。此前的注意力权重分配给历史位置，两次归一化的对象不同。',
        formula: `1 ÷ ${n(1 / best.probability)} ≈ ${n(best.probability)}`,
        result: `选出 ID ${best.id} · ${n(best.probability * 100, 3)}%`,
        next: '将编号交给输出处理模块，并安排下一轮输入。',
        sources: ['sample', r.model.compressed ? 'deepVocab' : 'vocab'],
        variables: [
          ['sampled_token_ids', '选中 ID', pick.id],
          ['num_sampled', '选中数量', 1],
        ],
      }
    }
    case 'first':
    case 'output':
    case 'finish': {
      const last = output === c.output
      return {
        ...base,
        title: last ? '最后一个结果已经送到客户端' : `第 ${output} 个结果送到了哪里？`,
        summary: last
          ? '没有下一次计算，最后一个编号不会再产生自己的缓存。'
          : '同一个编号一份送往客户端，一份留给调度器作为下一轮输入。',
        formula: `${prompt} + ${output} − 1 = ${prompt + output - 1}`,
        result: `已返回 ${output} 个结果，处理了 ${s.processed} 个位置`,
        next: last
          ? '检查异步保存是否已经完成。'
          : s.engine === 'P'
            ? '把首个结果和缓存交给生成端。'
            : `ID ${s.generated.at(-1)} 将成为 #${s.processed + 1}。`,
        sources: ['output', 'sample'],
        variables: [gen, ['sampled_token_ids', '本轮最后一个 ID', s.generated.at(-1)!]],
      }
    }
    case 'handoff': {
      const media = !!ops.find((x) => x.kind === 'send' && x.name === '媒体特征')
      return {
        ...base,
        title: media ? '把图像特征交给输入端' : '把推理交给生成端',
        summary: media
          ? '编码结果随输入一起送给模型。此时还没有生成缓存。'
          : '两台实例有各自的显存。即便页号相同，也需要实际交付数据。',
        formula: media
          ? '64 × 4096 × 2 B = 512 KiB'
          : c.handoff === 'peer'
            ? '输入端 → 生成端'
            : '已发布的整块 → 生成端显存',
        result: e.title,
        next: e.effect,
        sources: [media ? 'media' : c.handoff === 'peer' ? 'peerHandoff' : 'sharedHandoff'],
        variables: media
          ? [['encoder_outputs', '图像特征', '64 × 4096']]
          : [
              request,
              pages,
              [c.handoff === 'peer' ? '_connector_metadata' : 'prefill_req_data', '请求', 'R17'],
            ],
      }
    }
    case 'draft':
      return {
        ...base,
        title: '一次可以确认几个候选？',
        summary: '目标模型同时检查多个草稿。接受长度由实验条件指定，未通过的候选不计入已确认结果。',
        formula: `${e.verification!.accepted} 个接受 + 1 个纠正或额外结果`,
        result: `本轮返回 ${e.verification!.accepted + 1} 个`,
        sources: ['draft'],
        variables: [
          ['num_sampled', '确认数', e.verification!.accepted + 1],
          ['num_rejected', '拒绝数', e.verification!.proposed - e.verification!.accepted],
        ],
      }
    case 'encode':
      return {
        ...base,
        title: '把图像变成模型可以使用的特征',
        formula: '64 个示例特征位置',
        result: s.status,
        sources: ['media'],
        variables: [['encoder_outputs', '媒体特征', '64 × 4096']],
      }
    case 'drain':
      return {
        ...base,
        title: '结果已返回，显存为什么还没释放？',
        summary: '保存还在读取这份数据。过早归还页，新的请求可能覆盖它。',
        formula: `${n(r.saveEnd, 4)} − ${n(e.at, 4)} ms`,
        result: `继续等 ${n(e.end - e.at, 4)} ms`,
        next: '写回确认后再归还请求持有的页。',
        sources: ['finish', 'commit'],
        variables: [request, ['block_ids', '保留页', pageIds.join('、')]],
      }
    case 'release':
      return {
        ...base,
        title: s.failed && !output ? '请求已终止，释放已分配的页' : '请求归还了哪些资源？',
        summary: '请求不再能使用原块表。完整缓存仍可被新请求命中，空闲页也可能被重新分配。',
        formula: `${e.returned?.length ?? 0} 个页引用 → 0`,
        result: `输入实际计算 ${r.recomputed} 个位置`,
        next: output ? '重放相同输入，比较省下的计算。' : '调整故障或容量后再运行。',
        sources: ['release', 'finish'],
        variables: [request, ['request_id', '归还方', 'R17']],
      }
    case 'reject':
      return {
        ...base,
        formula: '无法继续处理请求',
        result: '停止生成',
        sources: [s.failed ? 'invalid' : 'allocate'],
        variables: [request],
      }
    default:
      throw Error('Missing operation ' + op)
  }
}
