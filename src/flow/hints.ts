import type { Journey } from './useJourney'
export function sourceHint(id: string, j: Journey) {
  if (!id) return ''
  const [k, i, b, d] = id.split(':')
  const r = j.trace
  const devices: Record<string, string> = {
    engine: 'CPU · EngineCore 处理请求与调度',
    scheduler: 'Scheduler · 本轮用了 ' + j.event.state.used + ' 个预算位置',
    pool: 'KV Cache Manager · 查看物理分配',
    hbm: 'HBM · 设备驻留页',
    ssd: r.scenario.backend + ' · 归档存储',
    dram: 'DRAM · 主机缓存与传输缓冲',
    transfer: '设备与存储之间的数据通道',
    connector: 'Connector · 查询与数据交付',
    board: '服务器 · 当前执行实例',
    bits: '反查这个元素的两个字节',
    layout: '查看层与块表的映射',
    tensor: '进入层内张量',
    queue: '请求队列',
  }
  switch (k) {
    case 'history':
      return '追踪选中位置的完整生命周期'
    case 'key':
      return '查看当前键向量的张量布局'
    case 'value':
      return '查看这一分量的 BF16 编码'
    case 'position':
      return '位置 #' + (+i + 1) + ' · ID ' + r.tokens[+i]
    case 'candidate': {
      const x = j.sampled?.candidates.find((v) => v.id === +i)
      return x
        ? 'ID ' + i + ' · logit ' + x.value.toFixed(5) + ' · ' + (x.probability * 100).toFixed(2) + '%'
        : ''
    }
    case 'dispatchRank':
      return '查看 Rank ' + i + ' 的存储键'
    case 'sampleStep':
      return '查看本次采样的候选概率'
    case 'returnQ':
      return '回看实际用于投影的查询行'
    case 'rank':
    case 'chip':
      return '计算封装 · ' + (j.setup ? '拆解或收拢' : '查看设备')
    case 'bank':
      return 'HBM · 查看 Rank ' + i + ' 的物理页'
    case 'sampleCell':
      return '位置 ' + ((j.projection?.left ?? 0) + +i + 1) + '　局部维度 ' + (+b + 1)
    case 'bar':
      return j.projection?.data.series[+i]?.name + ' · 第 ' + (+b + 1) + ' 项'
    case 'query':
      return 'Q' + i + ' · 查看共享表示'
    case 'group':
      return 'G' + i + ' · ' + r.plan.groups[+i]?.kind
    case 'job':
      return '请求 R' + i + ' · 查看当前进度'
    case 'layer':
      return 'L' + i + ' · G' + b + ' · 展开张量'
    case 'part':
      return r.plan.parts[+i]?.name
    case 'head':
      return '本地头 H' + i
    case 'page':
      return 'G' + b + ' · B' + i + ' · 查看该页张量'
    case 'block':
      return 'B' + i + ' · ' + (r.prefix.sources[+i] ?? '追加计算')
    case 'cell':
      return '头 ' + i + '　位置 ' + (+b + 1 + j.info.block * r.scenario.block) + '　通道 ' + d
    case 'matrix': {
      const weight = j.attention?.weights[+i]
      return (
        `Q${j.target.query + 1} × K${+i + 1}` + (weight === undefined ? '' : '　α = ' + weight.toFixed(7))
      )
    }
    case 'task':
      return r.tasks[+i]?.name
  }
  return devices[k] ?? ''
}
