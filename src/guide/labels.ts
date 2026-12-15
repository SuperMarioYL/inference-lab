import { positionText } from '../debug/input'
import type { Lens } from '../flow/tour'
import type { Journey } from '../flow/useJourney'
import type { Selection } from '../world/selection'
import type { SceneAnchor } from '../world/spatial'
import type { Rig } from '../world/useCamera'

type Label = { at: SceneAnchor; label: string; value: string; action: string; left?: boolean }

// Each caption points to a world-space anchor on the selected request, never
// to fixed screen coordinates. A lens change keeps the same teaching step.
export function guideLabels(j: Journey, rig: Rig, s: Selection): Label[] {
  const { target: t, info: i, trace: r } = s
  const word = positionText(j.trace, t.token)
  const id = '#' + (t.token + 1)
  const name = word + ' ' + id
  const page = i.ref ? 'P' + i.ref.id + ' · 第 ' + (i.slot + 1) + ' 格' : '尚未分配'
  const labels: Label[] = []
  function note(at: SceneAnchor, label: string, value: string, action: Lens, left = false) {
    const focus =
      rig.lens === action || (rig.lens === 'hardware' && at === 'hbm') ? 'anchor:' + at : 'focus:' + action
    labels.push({ at, label, value, action: focus, left })
  }
  switch (rig.lens) {
    case 'overview':
    case 'side':
      note('token', '输入 · ' + (j.guide?.edited ? id : name), '橙色为当前词元', 'model', true)
      note('output', '模型', '预测下一个词', 'model')
      note('scheduler', '调度器', 'vLLM 安排计算', 'execution', true)
      note('tensor', '缓存', '保存算好的数据', 'data')
      note('die', '计算卡', '执行模型计算', 'hardware', true)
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
        j.guide?.edited ? '已替换 ' + id : name,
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
        const chosen = output ? r.readouts.at(-1)! : r.readouts[0]
        note(
          'winner',
          '选中 ID ' + chosen.id,
          (chosen.candidates[0].probability * 100).toFixed(2) + '% · 最高',
          'model',
        )
        if (output)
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
