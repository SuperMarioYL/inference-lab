import { metrics, ms } from '../flow/trace'
import { bytes } from '../atlas/address'
import { figureCaption } from '../flow/figureText'
import { loadCaption } from '../flow/tour'
import type { Journey } from '../flow/useJourney'
import { transferAt, type Selection } from './selection'

/** One consequence per stop. Detailed derivations remain in the inspector. */
export function narration(j: Journey, s: Selection): [string, string] {
  const { trace: r, event: e, target: t, info: i } = s,
    c = r.scenario,
    p = r.plan
  const cue = j.sample.cue,
    state = e.state
  const kind = cue.event === e ? cue.kind : e.kind
  const pos = t.token + 1
  const op = transferAt(s, j.time)
  const page = i.ref ? 'P' + i.ref.id : null
  const copy = cue.task === undefined ? undefined : r.tasks[cue.task]
  const count = r.input.length
  switch (kind) {
    case 'entry':
      return [
        `R17 带着 ${count} 个位置进入引擎`,
        `输入已经分词。第 ${pos} 个位置属于 B${i.block}，页内偏移 ${i.slot}。先看这份历史状态能否复用。`,
      ]
    case 'lookup': {
      if (state.engine === 'D') return [e.title, e.reason]
      const { local, credit, queried } = r.prefix
      if (queried !== credit)
        return [
          e.title,
          `本地命中 ${local}，外部匹配 ${queried}。检查对齐和尾部保留后，外部可计入 ${credit}。`,
        ]
      if (!local && !credit)
        return ['没有可复用的前缀', `从位置 1 开始，分块完成 ${count} 个位置的 Prefill。`]
      return [
        `前缀匹配到第 ${local + credit} 个位置`,
        `本地已有 ${local}，外部匹配 ${credit}。${credit ? '收到有效回执后，' : '因此'}还要计算 ${count - local - credit} 个输入位置。`,
      ]
    }
    case 'copy':
      return [`把 B${copy?.block} 拷进显存`, loadCaption(r, cue)]
    case 'arrival': {
      const binding = state.pages.find((pg) => pg.block === copy?.block && pg.group === t.group)
      const busy = state.others.filter((o) => o.used).map((o) => 'R' + o.id)
      const waiting =
        op?.block !== undefined
          ? `B${op.block} 仍在${op.kind === 'read' ? '从后端读取' : '拷入显存'}`
          : '还在等整批回执'
      return [
        `B${copy?.block} 已拷入${binding ? ' P' + binding.id : '显存'}，为什么还在等？`,
        `${waiting}。调度器记账 ${state.accounted}，有效前缀只有 ${state.ready}。${busy.length ? busy.join('、') + ' 继续执行。' : ''}`,
      ]
    }
    case 'groups':
      return [
        `${p.layers} 层，${p.groups.length} 张块表`,
        c.model === 'mixed'
          ? c.fa === 2 && c.sw === 3
            ? '按类型分桶，组宽取 2。滑窗层交错分给两组，W0 与 W2 在 G1，W1 在 G2，余下一格对齐。'
            : `全注意力和滑窗分别分桶，按组宽 ${p.groups[0].width} 交错排入各组。选中任一层可核对它的块表。`
          : `全部全注意力层共用同一组页号。切换 B，比较相同输入在滑动窗口中的保留范围。`,
      ]
    case 'overlap':
      return [
        '下一层的读取与本层计算重叠',
        `L${copy?.layer} 计算时，Worker 预取 L${(copy?.layer ?? 0) + 1}。下一层只需要等待尚未完成的部分。`,
      ]
    case 'segment': {
      if (!i.scalar)
        return [`G${t.group} 使用${i.group.kind} 状态`, '这里保存的是状态快照，不能按普通 K/V 行的方式寻址。']
      if (!page)
        return [
          `第 ${pos} 个位置未绑定物理页`,
          `查看 G${t.group} 的窗口和当前块表，检查数学可见性与物理驻留。`,
        ]
      const g = i.geometry
      return [
        `从 ${page} 展开 L${t.layer}`,
        `槽位 ${i.ref!.id} × ${c.block} + ${i.slot} = ${i.linearSlot}。${g ? '段 ' + g.segmentIndex + ' · ' : ''}${i.kind.name}[${i.indices.join(', ')}]，${c.order} 排列。`,
      ]
    }
    case 'heads':
      return [
        `锁定 L${t.layer} 的本地头 H${t.head}`,
        `同一页内偏移 ${i.slot} 分别定位 K 和 V。K 用来计算相关性，V 决定这个位置能写入什么。`,
      ]
    case 'product':
      return [
        `Q${t.query + 1} 与 K${pos} 逐项相乘`,
        s.row && Number.isFinite(s.row.score)
          ? `在 ${s.row.width} 个通道上求和，再除以 √${s.row.width}。缩放分数为 ${s.row.score.toFixed(6)}，还需要和其他列一起归一化。`
          : e.reason,
      ]
    case 'sum':
      return [
        `第 ${pos} 列贡献了多少？`,
        s.row
          ? `${s.row.weight.toFixed(9)} × ${s.row.values[t.token].toFixed(4)} ≈ ${s.row.contributions[t.token].toFixed(9)}。汇总全行后，输出通道 D${t.dim} 为 ${s.row.result.toFixed(7)}。`
          : e.reason,
      ]
    case 'weight': {
      const name = `Q${t.query + 1}`
      if (!i.visible || !s.row || !Number.isFinite(s.row.score)) {
        return [
          `${name} 不读取位置 ${pos}`,
          !i.visible && i.group.kind === 'SWA'
            ? `当前窗口只覆盖 ${Math.max(1, t.query + 2 - i.group.window)}–${t.query + 1}，历史位置 ${pos} 已被排除。`
            : '检查当前层的稀疏选择、状态类型和块表。未参与的列不会计入本次计算。',
        ]
      }
      const row = s.row
      if (p.parts[0].name === 'Latent')
        return [
          `${name} 保留了哪些位置？`,
          `压缩表示按 ${p.parts.map((x) => x.name).join('、')} 分段。教学行在可见位置中保留 ${c.sparse}%，位置 ${pos} 通过筛选。`,
        ]
      if (c.model === 'gqa')
        return [
          `${name} 如何使用第 ${pos} 个位置？`,
          `Softmax 在 ${row.scores.filter(Number.isFinite).length} 个有效位置间分配权重。第 ${pos} 列的权重为 ${row.weight.toFixed(9)}。`,
        ]
      return [
        `${name} 如何使用第 ${pos} 个位置？`,
        `${p.parts[0].name === 'K' ? 'K 决定分数。' : '教学行试算。'}权重 ${row.weight.toFixed(7)} × V[${t.dim}] ${row.values[t.token].toFixed(4)} ≈ ${row.contributions[t.token].toFixed(7)}，全行合计 ${row.result.toFixed(7)}。`,
      ]
    }
    case 'communication':
    case 'collective': {
      const job = op?.kind === 'collective' ? op : (copy ?? s.local.find((t) => t.kind === 'collective'))
      return job
        ? [
            job.name + ' · ' + bytes(job.bytes ?? 0),
            job.collective === 'TP'
              ? '归约本轮的部分结果，历史 KV 仍留在各自的 Rank。通信量为合并估算。'
              : job.collective === 'EP'
                ? '按路由把激活交给专家，再收回输出。连线表示通信组内可能的路径，多层通信量合并估算。'
                : '在相邻流水级之间交接激活，下一段模型才能继续。',
          ]
        : [e.title, e.reason]
    }
    case 'preempt':
      return [
        e.title,
        `${e.evicted?.map((id) => 'R' + id).join('、')} 让出页给 R17。模型保留已生成的 ID，重入时再计算被回收的 KV。`,
      ]
    case 'handoff':
      return [
        e.title,
        op?.kind === 'send' && op.source === 'E'
          ? `E 向 P 端传递 ${bytes(op.bytes ?? 0)} 编码特征。之后 P 向 D 端交接的才是 KV。`
          : e.reason,
      ]
    case 'receive':
    case 'layerLoad':
    case 'encode':
    case 'reject':
      return [e.title, e.reason]
    case 'resume':
      return [e.title, e.effect]
    case 'save':
      return [e.title, e.reason]
    case 'release': {
      const result = metrics(r)
      const times = [
        result.ttft !== null ? 'TTFT ' + ms(result.ttft) : '',
        result.tpot !== null ? 'TPOT ' + ms(result.tpot) : '',
      ].filter(Boolean)
      return [
        e.title,
        [
          `生成 ${state.generated.length} 个 token，归还 ${e.returned?.length ?? 0} 个页引用。`,
          times.length ? '模拟 ' + times.join(' · ') : '当前任务已终止。',
        ].join(''),
      ]
    }
    case 'finish':
    case 'drain':
      return [e.title, e.effect]
    default:
      return [e.title, figureCaption(j)]
  }
}
