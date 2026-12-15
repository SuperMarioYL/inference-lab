import { range, type Run } from './cache'
import { softmax, online, dot, norm } from './math'
import { activationWindow, vocabulary, type Head } from '../flow/numerics'
import { pageHistory } from './scheduler'
import type { Lesson } from '../lessons'

export type Params = Record<string, number>
export type Control = {
  name: string
  min: number
  max: number
  step: number
  value: number
  options?: string[]
}
export type Series = { name: string; values: number[]; labels?: string[] }
// Scalar experiments have no clock. Each update recomputes all figures from the same inputs.
/** Local routing illustration in the configurable communication exercise. */
export function expertRoute(id: number, k = 2) {
  return range(8)
    .sort((a, b) => Math.sin(b * id) - Math.sin(a * id))
    .slice(0, k)
}

export function experiment(
  topic: Lesson,
  params: Params,
  run: Pick<Run, 'tokens' | 'compute'>,
  h: Head,
  t: number,
  layer: number,
) {
  const { id, kind } = topic
  const controls: Control[] = [],
    series: Series[] = []
  let layout: { count: number; groups: number; latent: boolean; index: number; seq: number } | undefined
  function number(name: string, min: number, max: number, fallback: number, step = 1, options?: string[]) {
    const value = Math.min(max, Math.max(min, params[name] ?? fallback))
    controls.push({ name, min, max, step, value, options })
    return value
  }
  const choose = (name: string, options: string[], init = 0) =>
    number(name, 0, options.length - 1, init, 1, options)
  const plot = (name: string, values: number[], labels?: string[]) => series.push({ name, values, labels })
  let result = '',
    formula = '',
    focus = -1
  const n = run.tokens.length
  const fmt = (x: number) => Number(x.toFixed(3))
  if (kind === 'tensor') {
    if (id === 'tokenizer') {
      const sample = choose('文本', ['大模型推理', '缓存可以复用', '推理需要缓存'])
      const split = choose('分词粒度', ['单字', '词组'], 1)
      const vocab = [
        '大',
        '模',
        '型',
        '推',
        '理',
        '缓',
        '存',
        '可',
        '以',
        '复',
        '用',
        '需',
        '要',
        '大模型',
        '推理',
        '缓存',
        '可以',
        '复用',
        '需要',
      ]
      const words = [
        ['大模型', '推理'],
        ['缓存', '可以', '复用'],
        ['推理', '需要', '缓存'],
      ][sample]
      const pieces = split ? words : words.join('').split('')
      const ids = pieces.map((w) => vocab.indexOf(w) + 1)
      plot('词表 ID', ids, pieces)
      result = `${pieces.join('  /  ')} → [${ids.join(', ')}]，共 ${ids.length} 个位置。`
    } else if (id === 'logits' || id === 'sampling') {
      const temp = number('温度', 0.1, 2, 1, 0.1),
        k = number('Top-K', 1, 16, 16)
      const r = number('采样分位', 0.01, 0.99, 0.56, 0.01)
      const logits = vocabulary(h.hidden[t]).output
      const threshold = [...logits].sort((x, y) => y - x)[k - 1]
      const prob = softmax(
        logits.map((v) => (v < threshold ? -Infinity : v)),
        temp,
      )
      let sum = 0
      focus = prob.findIndex((v) => (sum += v) >= r)
      plot('Logits', logits)
      plot('候选概率', prob)
      formula = 'p_i=\\operatorname{softmax}(z/T)_i'
      result = `分位采样 → 候选 ID ${focus + 300}，概率 ${fmt(prob[focus] * 100)}%。使用同一教学词表。主线取最高分，此处可以试验其他采样条件。`
    } else if (id === 'prefill' || id === 'decode') {
      const r = number('新增输出数', 1, 10, 3)
      const reuse = choose('前缀', ['禁用', '复用'], 1)
      const pre = reuse ? run.compute : n
      plot('每次前向计算的位置', [pre, ...range(r - 1).map(() => 1)])
      plot(
        '每轮末尾的 KV 位置',
        range(r).map((i) => n + i),
      )
      result = `首轮计算 ${pre} 个位置，之后 ${r - 1} 轮各输入 1 个。最后一个输出尚未写入 KV。`
    } else {
      const before = h.embedding[t]
      const data: Record<string, [string, number[], string]> = {
        embed: ['嵌入向量', h.embedding[t], 'x_t=E[\\mathrm{id}_t]'],
        model: ['层输出', h.hidden[t], 'x_{l+1}=u+\\mathrm{FFN}(\\mathrm{Norm}(u))'],
        norm: ['归一化后', h.normalized[t], 'y_i=x_i/\\sqrt{\\mathrm{mean}(x^2)+\\epsilon}'],
        residual: ['残差相加', h.residual[t], 'u=x+W_O\\mathrm{Attention}(x)'],
        ffn: ['FFN 输出', h.ffn[t], 'y=W_d(\\mathrm{SiLU}(W_g x)\\odot W_u x)'],
      }
      const [title, vector, eq] = data[id]
      const dim = number('查看维度', 1, 8, 3) - 1
      if (id !== 'embed') plot('输入', id === 'ffn' ? norm(h.residual[t]) : before)
      if (id === 'residual') plot('多头投影结果', h.projected[t])
      plot(title, vector)
      focus = dim
      formula = eq
      result = `ID ${run.tokens[t]} 的第 ${dim + 1} 维 · ${title} ${fmt(vector[dim])}。`
    }
  } else if (kind === 'arch') {
    const heads = [4, 8, 16, 32][choose('查询头数', ['4', '8', '16', '32'], 1)],
      seq = number('上下文长度', 128, 8192, 2048, 128)
    const bytes = choose('KV 精度', ['BF16', 'FP8']) ? 1 : 2
    const ratios = range(Math.log2(heads)).map((i) => 2 ** (i + 1))
    const kvHeads =
      id === 'mqa' ? 1 : id === 'gqa' ? heads / ratios[choose('每组 Q 头数', ratios.map(String))] : heads
    const latent = ['mla', 'dsa'].includes(id)
    const window = id === 'hybrid' ? number('局部窗口', 64, seq, 256, 64) : seq
    const index = id === 'dsa' ? number('检索 Top-K', 16, seq, 128, 16) : seq
    layout = { count: heads, groups: latent ? 1 : kvHeads, latent, index, seq }
    const width = latent ? 512 + 64 : kvHeads * 128 * 2
    const lengths = range(6).map((i) => (i % 2 === 1 ? window : seq))
    const loads = lengths.map((len) => width * bytes * len + (id === 'dsa' ? len * 128 : 0))
    plot(
      '各层 KV · MiB',
      loads.map((x) => x / 2 ** 20),
    )
    plot(
      '每层读取位置',
      lengths.map((len) => Math.min(index, len)),
    )
    formula = latent ? 'B=L S (512+64)b+B_{index}' : 'B=2\\sum_l S_l H_{KV} d b'
    result = `${heads} 个 Q 头，${latent ? '共享 512 维潜向量与 64 维位置分量' : kvHeads + ' 组 KV，头维度 128'}。6 层共 ${fmt(loads.reduce((a, b) => a + b, 0) / 2 ** 20)} MiB${id === 'dsa' ? '，含每位置 128 B 示例索引' : ''}。忽略对齐和量化元数据。`
  } else if (kind === 'policy') {
    if (id === 'share') {
      const common = number('共享完整块', 1, 4, 2)
      const alive = choose('持有引用', ['两个请求', '释放 R1', '全部释放'])
      const refs = range(8 - common).map((i) =>
        i < common ? 2 - alive : i < 4 ? Number(!alive) : Number(alive < 2),
      )
      plot('物理页引用计数', refs)
      result = `每个请求 4 页，初始共用 ${8 - common} 页。当前 ${refs.filter((x) => x === 0).length} 页可回收。`
    } else {
      const cap = number('页容量', 1, 5, 3),
        step = number('访问步', 1, 9, 6)
      const pattern = [0, 1, 2, 0, 3, 1, 0, 2, 4].slice(0, step)
      const history = pageHistory(cap, pattern),
        current = history.at(-1)!
      plot(
        '命中记录',
        history.map((s) => +s.hit),
        pattern.map((i) => 'B' + i),
      )
      plot(
        '保留顺序 · 旧 → 新',
        current.ids.map((_, i) => i + 1),
        current.ids.map((i) => 'B' + i),
      )
      result = `访问 B${pattern.at(-1)}，${current.hit ? '刷新热度' : current.evicted === null ? '分配空页' : '淘汰 B' + current.evicted}。累计命中 ${history.filter((f) => f.hit).length} 次。`
    }
  } else if (kind === 'opt') {
    if (id === 'flash' || id === 'online') {
      const chunk = number('分块长度', 1, n, 4)
      const trace = online(
        h.scores[t].slice(0, t + 1),
        h.v.map((v) => v[0]),
        chunk,
      )
      const step = number('计算到第几块', 1, trace.length, trace.length)
      const selected = trace[step - 1]
      plot(
        '累计分母',
        trace.map((x) => x.den),
      )
      plot(
        '输出第 1 维',
        trace.map((x) => x.output),
      )
      formula = 'm^{\\prime}=\\max(m,\\max s_i)'
      focus = step - 1
      result = `运行最大值 ${fmt(selected.max)}，当前输出 ${fmt(selected.output)}。完整分块输出 ${fmt(trace.at(-1)!.output)}，常规计算 ${fmt(h.attention[t][0])}。当前行只需暂存至多 ${Math.min(chunk, t + 1)} 个分数。`
    } else if (id === 'fusion') {
      const ops = number('连续算子', 2, 9, 4),
        bytes = number('张量 MiB', 1, 128, 32)
      plot('读写量 · MiB', [2 * ops * bytes, 2 * bytes], ['独立', '融合'])
      result = `若中间结果全部留在片上，省去 ${(ops - 1) * 2 * bytes} MiB 的读写。`
    } else if (id === 'cuda' || id === 'acl') {
      const b = number('本轮批大小', 1, 40, 13),
        kernels = number('算子数', 2, 48, 18)
      const bucket = [1, 2, 4, 8, 16, 32].find((v) => v >= b)
      plot('实际 / 执行大小', [b, bucket ?? b])
      plot('提交次数', [kernels, bucket ? 1 : kernels])
      result = bucket
        ? `命中 ${bucket} 档，填充 ${bucket - b} 个位置。示例整图回放只提交一次。`
        : '超出最大捕获档位 32，示例回到即时执行。'
    } else if (id === 'quant') {
      const bits = [4, 8, 16][choose('位宽', ['4 bit', '8 bit', '16 bit'], 1)]
      const v = h.k[t],
        scale = Math.max(...v.map(Math.abs)) / (2 ** (bits - 1) - 1)
      const out = v.map((x) => Math.round(x / scale) * scale)
      plot('原始值', v)
      plot('反量化值', out)
      formula = '\\hat x=s\\cdot\\mathrm{round}(x/s)'
      result = `8 个分量占 ${bits} B，另需存缩放系数。最大绝对误差 ${Math.max(...out.map((x, i) => Math.abs(x - v[i]))).toPrecision(3)}。`
    } else if (id === 'lora') {
      const r = number('秩 r', 1, 8, 2),
        a = number('增量系数', 0, 2, 0.4, 0.1)
      const base = h.hidden[t],
        delta = range(8).map((i) =>
          range(r).reduce(
            (sum, j) =>
              sum +
              (Math.cos(i + j) *
                dot(
                  base,
                  range(8).map((k) => Math.sin(j * 3 + k)),
                ) *
                a) /
                8,
            0,
          ),
        )
      plot('基础向量', base)
      plot(
        '加入增量',
        base.map((x, i) => x + delta[i]),
      )
      result = `8×8 示例需要 ${16 * r} 个适配器参数。改变权重会改变后续缓存。`
      formula = 'y=Wx+\\alpha B(Ax)'
    } else {
      const depth = number('草稿长度', 1, 8, 4),
        accept = number('首处分歧前的长度', 0, depth, 2)
      const target = range(depth + 1).map((i) => run.tokens[i % n])
      const draft = target.slice(0, depth).map((v, i) => (i === accept ? v + 1 : v))
      plot('草稿 ID', draft)
      plot('目标 ID', target)
      plot('提交输出', target.slice(0, accept + 1))
      focus = accept
      result = `本轮接受 ${accept}/${depth}，加 1 个${accept === depth ? '额外' : '纠正'} token，共输出 ${accept + 1} 个。`
    }
  } else if (kind === 'sparse') {
    if (id === 'ec') {
      const same = choose('媒体', ['原图', '换图']) === 0
      const present = number('可用分块', 0, 4, 4)
      plot(
        '媒体分块可用性',
        range(4).map((i) => +(same && i < present)),
      )
      result =
        same && present === 4
          ? '完整命中，跳过编码。更改文本仍需独立检查解码器前缀。'
          : '未完整命中，需要编码。不同图片的占位 token 相同也不能共用特征。'
    } else if (id === 'hla' || id === 'fawa') {
      const cap = number('连续 FA 块', 1, 8, 6),
        missing = number('移除快照位置', 1, 8, 6)
      const state = range(8).map(
        (i) => i + 1 !== missing && ((i + 1) % 2 === 0 || (id === 'fawa' && i === 2)),
      )
      const hit = state.findLastIndex((exists, i) => exists && i < cap) + 1
      plot(
        '连续前缀',
        range(8).map((i) => +(i < cap)),
      )
      plot('有效边界状态', state.map(Number))
      result = `按每块 4 个位置，FA 上界 ${cap * 4}。最近可恢复边界为 ${hit * 4}${id === 'hla' ? '，示例对齐粒度 8' : ''}。`
      focus = hit - 1
    } else if (id === 'blend' || id === 'recompute') {
      const shift = number('交换前两段', 0, 1, 1),
        budget = number('额外重算位置', 0, 8, 3)
      const order = shift ? [4, 5, 6, 7, 0, 1, 2, 3] : range(8)
      const alt = activationWindow(
        order.map((i) => run.tokens[i]),
        layer,
      )
      const diff = order.map((i, j) => Math.hypot(...alt.hidden[j].map((x, k) => x - h.hidden[i][k])))
      const indices = range(8)
        .sort((a, b) => diff[b] - diff[a])
        .slice(0, budget)
      plot('原顺序', run.tokens.slice(0, 8))
      plot(
        '新顺序',
        alt.embedding.map((_, j) => run.tokens[order[j]]),
      )
      plot('上下文偏差', diff)
      plot(
        '选中重算',
        diff.map((v, i) => +(v > 0 && indices.includes(i))),
      )
      result = shift
        ? `A / B → B / A，位置偏移 ±4。用完整前向的隐藏向量差模拟候选排序，选取 ${budget} 个位置。`
        : '顺序未改变，无需位置修正。'
    } else {
      const k = number('候选数', id === 'kvstar' ? 2 : 1, n, 4)
      const q = h.q[n - 1 - (id === 'kvstar' ? number('查询滞后', 0, 5, 1) : 0)]
      const rank = h.k.map((v, i) =>
        id === 'gsa'
          ? q.filter((x, d) => Math.sign(x) === Math.sign(v[d])).length
          : id === 'kvstar' && (i === 0 || i === n - 1)
            ? 100
            : dot(q, v),
      )
      const indices = range(n)
        .sort((a, b) => rank[b] - rank[a])
        .slice(0, k)
      const kept = h.weights[n - 1].map((x, i) => (indices.includes(i) ? x : 0))
      plot(id === 'gsa' ? '相同比特数' : '候选得分', rank)
      plot('保留的原始权重', kept)
      result = `每个位置代表一块，候选覆盖原注意力权重的 ${fmt(kept.reduce((a, b) => a + b, 0) * 100)}%。该值不代表任务准确率。`
    }
  }
  return { controls, series, formula, result, focus, layout }
}
export type Experiment = ReturnType<typeof experiment>

export function cluster(
  id: string,
  params: Params,
  run: Pick<Run, 'tokens' | 'local' | 'external'> & { blocks: { id: number; full: boolean }[] },
) {
  const controls: Control[] = []
  function selector(name: string, options: string[], fallback = 0) {
    const value = Math.min(params[name] ?? fallback, options.length - 1)
    controls.push({ name, options, value, min: 0, max: options.length - 1, step: 1 })
    return value
  }
  let result = '',
    link = '',
    nodes: { name: string; parts: number[]; role: string }[] = []
  const edges: [number, number][] = []
  const pd = ['pd', 'epd'].includes(id)
  const collective = ['AllReduce', 'AllGather', 'ReduceScatter', 'All-to-All', 'Broadcast']
  if (pd) {
    const split = selector('交接路径', ['共享 Store', '独立传输'])
    const done = split || selector('写入可见', ['是', '否']) === 0
    const encoder = id === 'epd'
    const [at, bt] = encoder ? [1, 2] : [0, 1]
    if (encoder) nodes.push({ name: 'Encoder', parts: [0, 1], role: '媒体编码' })
    nodes.push({ name: 'Prefill', parts: run.blocks.map((b) => b.id), role: '前缀复用与计算' })
    nodes.push({
      name: 'Decode',
      parts: split
        ? run.blocks.map((b) => b.id)
        : done
          ? run.blocks.filter((b) => b.full).map((b) => b.id)
          : [],
      role: '逐步生成',
    })
    if (!split) nodes.push({ name: 'Store', parts: done ? nodes[bt].parts : [], role: '完整块' })
    if (encoder) edges.push([0, 1])
    if (split) edges.push([at, bt])
    else edges.push([at, bt + 1], [bt + 1, bt])
    link = split ? 'KV 传输' : '写入 / 读取'
    result =
      `P 端复用 ${run.local + run.external} 个位置。` +
      (split
        ? '独立传输协议交接当前请求的 KV，UCM 负责可复用前缀。'
        : done
          ? `D 可查到 ${nodes[bt].parts.length} 个完整块，尾部与首 token 仍按模型规则处理。`
          : 'D 查询时写入尚不可见，不能跳过对应计算。')
  } else {
    const n = [2, 4, 8][selector('设备数', ['2', '4', '8'], 1)]
    const all = range(n),
      chunks = range(16)
    const group = (xs: number[]) => all.map((i) => xs.filter((_, k) => k % n === i))
    const balanced = (xs: number[]) =>
      all.map((i) => xs.slice(Math.floor((i * xs.length) / n), Math.floor(((i + 1) * xs.length) / n)))
    let parts: number[][] = group(chunks),
      role = '分片'
    if (id === 'tp') {
      parts = balanced(chunks)
      role = '权重列'
      link = 'AllReduce'
      result = `单层 16 个输出通道，每卡 ${16 / n} 个。后续行并行的部分和通过归约合并。`
    } else if (id === 'pp') {
      const batches = selector('微批数', ['1', '2', '4', '8', '16'], 2)
      const b = 2 ** batches
      parts = balanced(chunks)
      role = '层'
      link = '激活'
      result = `均速 16 层，${b} 个微批经 ${b + n - 1} 个时间槽完成。理想利用率 ${((b / (b + n - 1)) * 100).toFixed(1)}%。`
    } else if (id === 'dp') {
      const count = selector('请求数', ['3', '7', '12', '18'], 2)
      parts = group(range([3, 7, 12, 18][count]))
      role = '请求'
      link = '分发'
      result = `每个副本持有完整权重，轮询分配后各卡处理 ${parts.map((p) => p.length).join(' / ')} 条请求。`
    } else if (id === 'ep' || id === 'moe') {
      const k = selector('Top-K', ['1', '2', '3'], 1) + 1
      const routes = run.tokens.map((t) => expertRoute(t, k))
      parts = all.map((i) => routes.flatMap((xs, j) => xs.filter((e) => e % n === i).map(() => j)))
      role = '激活'
      link = 'All-to-All'
      result = `8 个专家，每卡 ${8 / n} 个。${run.tokens.length} 个 token 共触发 ${routes.flat().length} 次专家计算，最忙的卡处理 ${Math.max(...parts.map((p) => p.length))} 次。`
    } else if (id === 'collective') {
      const op = selector('通信方式', collective)
      const after = selector('阶段', ['之前', '之后'], 1)
      link = collective[op]
      role = '数据'
      const before = all.map((i) =>
        op === 4 ? (i === 0 ? [0] : []) : op === 1 ? [i] : all.map((j) => i * n + j),
      )
      const reduced = all.map((j) => all.reduce((s, i) => s + i * n + j, 0))
      parts = !after
        ? before
        : all.map((i) => [reduced, all, [reduced[i]], all.map((j) => j * n + i), [0]][op])
      result = [
        '每个位置跨卡求和，所有卡得到完整结果。',
        '收集各卡持有的片段，所有卡得到拼接结果。',
        '先逐位置求和，每卡只保留自己的结果段。',
        '发送矩阵转置，每卡收到每位发送者的对应分片。',
        '从 rank 0 把相同数据发给所有接收者。',
      ][op]
    } else {
      parts = id === 'pcp' ? balanced(range(run.tokens.length)) : group(range(run.tokens.length))
      role = '位置'
      link = id === 'pcp' ? '交换 KV' : '归约输出'
      result = `示例采用${id === 'pcp' ? '连续' : '交错'}切分，最多 ${Math.max(...parts.map((p) => p.length))} 个位置 / 卡。具体分片粒度由内核和布局决定。`
    }
    nodes = parts.map((p, i) => ({ name: (id === 'pp' ? 'Stage ' : 'Rank ') + i, parts: p, role }))
    if (id !== 'dp') for (let i = 0; i < n - 1; i++) edges.push([i, i + 1])
    if (n > 2 && !['dp', 'pp'].includes(id)) edges.push([n - 1, 0])
  }
  return { nodes, edges, link, controls, result }
}
export type Cluster = ReturnType<typeof cluster>

export function metrics(run: { timing: { end: number } }, params: Params) {
  const controls: Control[] = []
  const read = (name: string, min: number, max: number, init: number, step = 1) => {
    const value = params[name] ?? init
    controls.push({ name, min, max, value, step })
    return value
  }
  const count = read('同时到达的请求', 1, 16, 6),
    output = read('输出长度', 1, 32, 8)
  const delay = read('基础排队 ms', 0, 20, 2),
    stall = read('额外停顿 ms', 0, 40, 5)
  const tt = read('首 token 目标 ms', 1, 120, 25),
    tp = read('TPOT 目标 ms', 1, 20, 4)
  const bw = read('显存带宽 TB/s', 0.5, 5, 2, 0.5),
    peak = read('峰值 TFLOP/s', 20, 400, 200, 10),
    intensity = read('FLOP/B', 1, 240, 48)
  const limit = Math.min(peak, bw * intensity)
  const itl = range(output - 1).map((i) => 100 / limit + (i === Math.floor((output - 1) / 2) ? stall : 0))
  const decode = itl.reduce((a, b) => a + b, 0)
  const tpot = decode / itl.length
  const pre = run.timing.end + 0.1
  const first = range(count).map((i) => delay + pre * (i + 1))
  const total = first.at(-1)! + decode
  const good = first.filter((v) => v <= tt && (output === 1 || tpot <= tp)).length
  const series: Series[] = [
    { name: 'TTFT · ms', values: first },
    { name: 'ITL · ms', values: itl.length ? itl : [0] },
    { name: 'Roofline · TFLOP/s', values: range(24).map((i) => Math.min(peak, bw * (i + 1) * 10)) },
  ]
  const result = `${limit < peak ? '带宽受限' : '计算受限'}，上界 ${limit} TFLOP/s。${good}/${count} 条请求达标。仅生成 1 个 token 时免除 TPOT 约束。`
  return {
    controls,
    series,
    result,
    layout: undefined,
    formula: 'P=\\min(P_{peak},BW\\cdot I)',
    focus: -1,
    first,
    itl,
    tpot,
    good,
    total,
    tps: (output * count * 1000) / total,
    goodput: (good * 1000) / total,
  }
}
