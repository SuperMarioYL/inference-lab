import { positionText } from '../debug/input'
import type { Beat } from './flow'
import type { Lens } from '../flow/tour'
import type { Journey } from '../flow/useJourney'
import type { Selection } from '../world/selection'
import type { SceneAnchor } from '../world/spatial'
import type { Rig } from '../world/useCamera'

type Label = { at: SceneAnchor; label: string; value: string; action: string; left?: boolean }

// Each caption points to a world-space anchor on the selected request, never
// to fixed screen coordinates. A lens change keeps the same teaching step.
export function guideLabels(j: Journey, rig: Rig, s: Selection, beat?: Beat): Label[] {
  const { target: t, info: i, trace: r } = s
  const word = positionText(j.trace, t.token)
  const id = '#' + (t.token + 1)
  const changed = r.scenario.edits.includes(t.token)
  const name = (changed ? '已替换' : word) + ' ' + id
  const page = i.ref ? 'P' + i.ref.id + ' · 第 ' + (i.slot + 1) + ' 格' : '尚未分配'
  const labels: Label[] = []
  function note(at: SceneAnchor, label: string, value: string, action: Lens, left = false) {
    const focus =
      rig.lens === action || (rig.lens === 'hardware' && at === 'hbm') ? 'anchor:' + at : 'focus:' + action
    labels.push({ at, label, value, action: focus, left })
  }
  const on = (at: SceneAnchor) => beat?.from === at || beat?.to === at || beat?.via === at
  switch (rig.lens) {
    case 'overview':
    case 'side':
      if (on('layer')) {
        note(
          'layer',
          '模型层 L' + t.layer,
          on('output') ? '合并信息' : rig.guide?.op === 'sum' ? '读取前文' : '计算 K 和 V',
          'model',
          on('output') || on('weight'),
        )
      }
      if (on('weight') && s.row)
        note('weight', name, '权重 ' + (s.row.weight * 100).toFixed(4) + '%', 'attention')
      if (on('winner')) {
        const chosen = r.readouts[Math.max(0, s.event.state.generated.length - 1)].candidates[0]
        note(
          'winner',
          '候选 ID ' + chosen.id,
          (chosen.probability * 100).toFixed(2) + '% · 最高',
          'model',
          on('generated'),
        )
      }
      if (on('generated'))
        note(
          'generated',
          '输出 ID ' + s.event.state.generated.at(-1),
          on('runner') ? '送回下一轮' : '返回结果',
          'model',
        )
      if (on('output')) note('output', '输出层', '给候选打分', 'model', on('winner'))
      else if (!on('layer') && !on('generated')) note('output', '模型层', '预测下一个词', 'model')
      if (rig.guide?.op === 'entry') note('token', '输入 · ' + name, '选中的词元', 'model', true)
      if (on('queue')) note('queue', '等待队列', '请求 R17', 'execution', true)
      if (on('scheduler') || (!on('queue') && !on('runner') && !on('connector')))
        note('scheduler', '执行层 · 调度器', 'vLLM 安排计算', 'execution', !on('queue'))
      if (on('runner'))
        note('runner', '执行器', rig.guide?.op === 'output' ? '准备下一轮' : '调用模型', 'execution')
      if (on('connector')) note('connector', 'UCM 接口', '管理外部缓存', 'execution')
      if (on('block')) note('block', '第 ' + (i.block + 1) + ' 块', name, 'data', !on('scheduler'))
      if (on('page')) note('page', '缓存地址', page, 'data', on('tensor'))
      if (on('tensor'))
        note(
          'tensor',
          i.kind.name + ' · 第 ' + (t.dim + 1) + ' 项',
          '第 ' + (i.slot + 1) + ' 格的内容',
          'tensor',
        )
      else if (!on('page') && !on('block')) note('tensor', '数据层 · 缓存', '保存算好的数据', 'data')
      if (on('hbm'))
        note('hbm', '显存', i.ref ? '计算卡 ' + t.rank : '计算卡上的内存', 'hardware', !on('ram'))
      if (on('ram')) note('ram', '主机内存', beat?.task ? '缓存的中转站' : '第二块', 'hardware', true)
      if (on('drive')) note('drive', '硬盘', '第三块', 'hardware')
      if (!on('hbm') && !on('ram') && !on('drive'))
        note('die', '硬件层 · 计算卡', '执行模型计算', 'hardware', true)
      break
    case 'hardware':
    case 'chip':
      note(
        'ram',
        '主机内存',
        rig.guide?.op === 'lookup' ? '第二块 · 等待复制' : '缓存的中转站',
        'hardware',
        true,
      )
      note(
        'hbm',
        '显存',
        rig.guide?.op === 'resume' ? '取回后可用 ' + j.event.state.ready + ' 个位置' : '计算卡上的内存',
        'chip',
      )
      if (rig.lens !== 'chip')
        note('drive', '硬盘', rig.guide?.op === 'lookup' ? '第三块 · 等待读取' : '先读到主机内存', 'hardware')
      break
    case 'tensor':
      note('page', name, page, 'data', true)
      note(
        'tensor',
        i.kind.name + ' · 第 ' + (t.dim + 1) + ' 项',
        '第 ' + (i.slot + 1) + ' 格的内容',
        'tensor',
      )
      break
    case 'data':
      note(
        'block',
        name,
        '第 ' + (i.block * r.scenario.block + 1) + '–' + (i.block + 1) * r.scenario.block + ' 个位置',
        'data',
        true,
      )
      note(
        'page',
        i.ref ? '显存页 P' + i.ref.id : '显存页池',
        i.ref ? '第 ' + (i.slot + 1) + ' 格' : '此位置未分配',
        i.ref ? 'tensor' : 'data',
      )
      if (i.ref)
        note(
          'tensor',
          i.usable ? '已有的 K 和 V' : '写入 K 和 V',
          i.usable ? '后续可以读取' : '等待本批完成',
          'tensor',
        )
      break
    case 'execution':
      note('queue', '等待队列', '请求在这里排队', 'execution', true)
      note('runner', '执行计算', '按批次交给计算卡', 'hardware')
      break
    case 'attention':
      note('layer', '查询 #' + (t.query + 1), '比较各位置的键 K', 'model', true)
      if (s.row) note('weight', name, '权重 ' + (s.row.weight * 100).toFixed(4) + '%', 'attention')
      break
    case 'model': {
      const output = rig.guide?.op === 'output'
      const distribution = rig.guide?.op === 'choose'
      if (output || distribution) {
        note('output', '输出投影', '给候选词元打分', 'model', true)
        const chosen = output ? r.readouts[s.event.state.generated.length - 1] : r.readouts[0]
        note(
          'winner',
          '选中 ID ' + chosen.id,
          (chosen.candidates[0].probability * 100).toFixed(2) + '% · 最高',
          'model',
        )
        if (output || on('generated'))
          note(
            'generated',
            '已生成 ' + s.event.state.generated.length + ' 个',
            s.event.state.generated.join(' · '),
            'overview',
          )
      } else {
        note('token', name, '输入序列', 'overview', true)
        note('layer', '模型层 ' + t.layer, '计算注意力', s.row ? 'attention' : 'model')
      }
      break
    }
  }
  return labels
}
