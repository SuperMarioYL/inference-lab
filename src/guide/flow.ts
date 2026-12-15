import { positionText } from '../debug/input'
import { numberText } from '../debug/lesson'
import type { Task } from '../flow/trace'
import type { Lens } from '../flow/tour'
import { selection, type Selection } from '../world/selection'
import type { SceneAnchor } from '../world/spatial'
import { chapters, start, type GuidePoint, type RepeatRuns } from './story'

// A line between abstract layers shows a dependency. Only a copy has a
// physical transfer interval, and only that interval drives the hardware.
export type Waypoint = keyof typeof layerOf
export type Beat = {
  name: string
  text: string
  from: Waypoint
  to: Waypoint
  via?: Waypoint
  kind: 'control' | 'data' | 'copy'
  lens: Lens
  scene: Selection
  seconds: number
  task?: Task
  row?: number
  payload?: string
}
export function flowSteps(s: Selection, point: GuidePoint, runs?: RepeatRuns): Beat[] {
  const { trace: r, target: t, info, event: e } = s
  const n = r.input.length,
    pos = t.token + 1,
    word = positionText(r, t.token)
  const page = info.ref ? `P${info.ref.id} 第 ${info.slot + 1} 格` : '未分配'
  const result: Beat[] = []
  function add(
    name: string,
    text: string,
    from: Waypoint,
    to: Waypoint,
    kind: Beat['kind'],
    lens: Lens = 'overview',
    extra: Partial<Pick<Beat, 'seconds' | 'task' | 'row' | 'scene' | 'via' | 'payload'>> = {},
  ) {
    result.push({ name, text, from, to, kind, lens, seconds: 4.6, scene: s, ...extra })
  }
  switch (chapters[point.chapter].op) {
    case 'entry': {
      const scene = { ...s, inputCenter: start.token }
      add(
        '送入队列',
        `「${word}」是第 ${pos} 个小片段，叫作词元。它的编号随整份请求进入等待队列。`,
        'token',
        'queue',
        'data',
        'overview',
        { scene, payload: word + ' · ID ' + r.tokens[t.token] },
      )
      add(
        '安排计算',
        `队列里有多条请求。调度器选中这一条，先检查 ${n} 个输入位置中哪些可以复用。`,
        'queue',
        'scheduler',
        'control',
        'overview',
        { scene },
      )
      add(
        '查块表',
        `调度器让缓存管理器按块查找。「${word}」属于第 ${info.block + 1} 块，每块放 ${r.scenario.block} 个位置。`,
        'scheduler',
        'block',
        'control',
        'overview',
        { scene },
      )
      break
    }
    case 'lookup':
      add(
        '查显存',
        `第一块已经在计算卡的显存里，前 ${r.prefix.local} 个位置可以直接用。`,
        'scheduler',
        'hbm',
        'control',
        'overview',
        { row: 0 },
      )
      add(
        '查内存',
        'UCM 查到第二块在主机内存里。这里只查位置，数据还没动。',
        'connector',
        'ram',
        'control',
        'overview',
        { row: 1 },
      )
      add(
        '查硬盘',
        '第三块在硬盘上。要先读入主机内存，再送到计算卡。',
        'connector',
        'drive',
        'control',
        'overview',
        { row: 2 },
      )
      add(
        '划分范围',
        `前 ${r.prefix.cut} 个位置有缓存。第 ${pos} 个位置「${word}」超出了这个范围，要新算。`,
        'block',
        'scheduler',
        'control',
        'overview',
        { row: 3 },
      )
      break
    case 'resume': {
      const wait = r.events.find((v) => v.kind === 'wait')!
      const scene = selection(r, wait, t)
      const tasks = scene.local
        .filter((task) => task.kind === 'h2d' || task.kind === 'read')
        .sort((a, b) => a.start - b.start)
      const duration = tasks.reduce((total, task) => total + task.end - task.start, 0)
      for (const task of tasks) {
        const read = task.kind === 'read',
          block = task.block!
        const text = read
          ? '第二块已到，但还得等第三块。现在把第三块从硬盘读到主机内存。'
          : block === 1
            ? '先把第二块从主机内存复制到显存。调度器仍在等整批数据。'
            : '再把第三块复制到显存。整批确认前，能直接用的仍只有第一块。'
        add(
          read ? '读硬盘' : block === 1 ? '取第二块' : '取第三块',
          text,
          read ? 'drive' : 'ram',
          read ? 'ram' : 'hbm',
          'copy',
          'hardware',
          {
            scene,
            row: block,
            task,
            payload: '第 ' + (block + 1) + ' 块',
            seconds: (10 * (task.end - task.start)) / duration,
          },
        )
      }
      add(
        '确认就绪',
        `UCM 向调度器报告整批就绪。可复用位置从 ${r.prefix.local} 增至 ${e.state.ready}，只需新算 ${r.recomputed} 个。`,
        'connector',
        'scheduler',
        'control',
      )
      break
    }
    case 'store': {
      const value = r.model.projections(t.token, t.layer, info.globalHead).cache.value[t.dim]
      add(
        '分配位置',
        `调度器为第 ${pos} 个位置预留显存页 ${page}。这时格子里还没有新数据。`,
        'scheduler',
        'page',
        'control',
      )
      add(
        '算出 K/V',
        `执行器让模型处理这一批词元。为「${word}」算出键 K 和值 V，供后面的位置读取。`,
        'runner',
        'layer',
        'control',
      )
      add(
        '写入显存',
        `模型把 K 和 V 写进显存里的 ${page}。中间标出的是这份数据的地址。`,
        'layer',
        'hbm',
        'data',
        'overview',
        { via: 'page', payload: 'V · ' + numberText(value, 8) },
      )
      add(
        '放大这一格',
        `沿页号找到 ${page}。记住 V 的第 ${t.dim + 1} 项 ${numberText(value, 8)}，下一步还会读到它。`,
        'page',
        'tensor',
        'control',
        'tensor',
      )
      break
    }
    case 'sum':
      add(
        '找回位置',
        `处理最后的问号时，模型要回看前文。根据块表，仍能在 ${page}找到「${word}」。`,
        'block',
        'page',
        'control',
        'data',
      )
      add(
        '读取 K/V',
        `显存把这一格的 K 和 V 提供给模型。之前写下的那个数是 ${numberText(s.row!.values[t.token], 8)}。`,
        'hbm',
        'layer',
        'data',
        'overview',
        { via: 'page', payload: 'V · ' + numberText(s.row!.values[t.token], 8) },
      )
      add(
        '分配权重',
        `问号用查询 Q 和每个位置的键 K 比较。「${word}」分到 ${(s.row!.weight * 100).toFixed(4)}% 的权重。`,
        'layer',
        'weight',
        'data',
        'attention',
        { payload: (s.row!.weight * 100).toFixed(4) + '%' },
      )
      add(
        '加权汇总',
        `把这个权重乘以刚才的 V，得到 ${s.row!.contributions[t.token].toFixed(7)}。各位置的贡献再相加。`,
        'weight',
        'layer',
        'data',
        'attention',
        { payload: s.row!.contributions[t.token].toFixed(7) },
      )
      break
    case 'choose': {
      const first = r.readouts[0]
      add(
        '合并信息',
        `把刚才得到的 ${first.headValue.toFixed(6)} 和其他计算结果合在一起，送到输出层。`,
        'layer',
        'output',
        'data',
        'overview',
        { payload: first.headValue.toFixed(6) },
      )
      add(
        '给候选打分',
        `输出层为 ${first.candidates.length} 个候选打分并换算成概率。橙色柱对应概率最高的编号。`,
        'output',
        'winner',
        'data',
        'model',
        { payload: (first.candidates[0].probability * 100).toFixed(2) + '%' },
      )
      add(
        '选出结果',
        `选中 ID ${first.id}，概率为 ${(first.candidates[0].probability * 100).toFixed(2)}%。这是教学词表的编号，不对应中文答案。`,
        'winner',
        'generated',
        'data',
        'model',
        {
          row: 0,
          scene: selection(r, r.events.find((x) => x.kind === 'first')!, t),
          payload: 'ID ' + first.id,
        },
      )
      break
    }
    case 'output':
      for (const [i, readout] of r.readouts.entries()) {
        const event = r.events.find(
          (v) => (v.kind === 'first' || v.kind === 'output') && v.state.generated.length === i + 1,
        )!
        const scene = selection(r, event, { ...t, query: readout.coords.query })
        const last = i === r.readouts.length - 1
        const text = last
          ? `最后一次用 ID ${r.readouts[i - 1].id} 算出 ID ${readout.id}。已达到输出上限，这个结果不用再送回模型。`
          : `生成的 ID ${readout.id} 交回执行器，作为第 ${readout.coords.query + 2} 个输入。前文的缓存继续使用。`
        add(
          '第 ' + (i + 1) + ' 轮',
          text,
          last ? 'winner' : 'generated',
          last ? 'generated' : 'runner',
          'data',
          last ? 'model' : 'overview',
          { scene, row: i, payload: 'ID ' + readout.id },
        )
      }
      break
    case 'release': {
      const { cold, warm, changed } = runs!
      const comparisons = point.edited ? [r, warm, changed] : [cold, r, warm]
      for (const [row, run] of comparisons.entries()) {
        const lookup = run.events.find((v) => v.kind === 'lookup')!
        const scene = selection(run, lookup, { ...t, query: n - 1 })
        const hit = !!scene.info.ref
        const label =
          run === cold ? '无缓存' : run === r ? '刚才这次' : run === warm ? '原样再问' : '只改一处'
        const text =
          run === changed
            ? `替换第 ${pos} 个词元后，第 ${r.prefix.cut + 1}–${n - warm.recomputed} 个位置所在的整块失效。加上末尾 ${warm.recomputed} 个，要算 ${run.recomputed} 个。`
            : run === warm
              ? `还保留着上次存好的完整块。「${word}」也能复用，只有末尾 ${run.recomputed} 个位置需要重新算。`
              : run === cold
                ? `没有找到缓存，全部 ${n} 个位置都要交给模型计算。`
                : `第一次只找到开头 ${r.prefix.cut} 个位置。剩下的 ${r.recomputed} 个位置包括「${word}」，都要新算。`
        add(label, text, 'block', hit ? 'page' : 'runner', 'control', hit ? 'data' : 'overview', {
          row,
          scene,
        })
      }
      break
    }
  }
  return result
}

export const layerOf = {
  token: 'model',
  layer: 'model',
  output: 'model',
  weight: 'model',
  generated: 'model',
  winner: 'model',
  queue: 'execution',
  scheduler: 'execution',
  runner: 'execution',
  connector: 'execution',
  tensor: 'data',
  page: 'data',
  block: 'data',
  hbm: 'hardware',
  ram: 'hardware',
  drive: 'hardware',
} as const satisfies Partial<Record<SceneAnchor, Lens>>
