import { bytes, fmt } from '../atlas/address'
import { focusNames } from './trace'
import { projectedQuery } from './access'
import type { Journey } from './useJourney'

// The one-line caption describes what changed. Terminology and local
// values belong to the geometry, derivations and controls to the inspector.
export function figureCaption(j: Journey) {
  const { trace: r, target: t, info: i, event: e } = j
  const { state: s, work } = e,
    c = r.scenario,
    p = r.plan
  if (j.focus !== e.focus) {
    switch (j.focus) {
      case 'layout':
        return `${p.layers} 层共用 ${p.groups.length} 张块表。L${t.layer} 属于 G${t.group}。`
      case 'tensor':
      case 'bits':
        if (!i.scalar) return `G${t.group} 使用专用状态页。`
        const coordinate = `L${t.layer} · ${i.kind.name}[${i.indices.join(', ')}]`
        const relation = !i.ref
          ? '当前无映射，仅展示布局。'
          : j.access?.created
            ? `本轮写入 P${i.ref.id}，等待提交。`
            : i.usable
              ? `从 P${i.ref.id} 读取。`
              : `P${i.ref.id} 尚不可读，数值为布局试算。`
        if (j.focus === 'bits')
          return `${coordinate}。${relation}${i.fileOffset === null ? '' : '按文件布局推算，偏移为 ' + fmt(i.fileOffset) + ' B。'}`
        return `${coordinate}。${relation}${c.order} 按${c.order === 'NHD' ? '位置、头' : '头、位置'}、通道寻址。`
      case 'attention': {
        if (!i.scalar) return '这种状态页不逐位置存放 K 和 V。'
        if (!projectedQuery(r, e, t)) return `当前步骤没有执行 Q${t.query + 1}。图中用同一序列试算该行。`
        const masked = !i.visible
          ? '被注意力掩码排除'
          : !Number.isFinite(j.attention?.score)
            ? '被稀疏筛选排除'
            : '参与这次加权求和'
        return `在 L${t.layer} 的全局头 H${i.globalHead}，第 ${t.token + 1} 个位置${masked}。`
      }
      case 'pool':
        return i.ref
          ? `G${t.group} 将 B${i.block} 映射到 P${i.ref.id}，页内偏移 ${i.slot}。`
          : `G${t.group} 中的 B${i.block} 在此刻没有绑定物理页。`
      case 'transfer':
        return (
          j.saving?.summary ??
          (j.ops.length ? `${r.plan.connector} · Rank ${t.rank} 的传输路径` : '当前没有搬运任务。')
        )
      case 'board':
      case 'chip':
        return `单个 Rank 管理 ${p.layersPerStage} 层，KV 池大小为 ${c.poolMiB} MiB。`
      case 'engine':
        return `R17 · ${s.status}。本轮使用 ${s.scheduled} 个计算位置。`
      default:
        return e.reason
    }
  }
  switch (e.kind) {
    case 'boot':
      return `每张卡划出 ${c.poolMiB} MiB 存放 KV，每个页号对应 ${bytes(p.poolWidth)}。`
    case 'entry':
      return `R17 携带 ${r.input.length} 个输入 ID，最多生成 ${c.output} 个新 token。`
    case 'queue':
      if (!s.scheduled) return `本轮有 ${c.budget} 个计算位置。先查找可复用的前缀，再分配预算。`
      return `R17 使用 ${s.scheduled} 个计算位置，同副本的其他请求使用 ${s.used - s.scheduled} 个，剩余 ${c.budget - s.used} 个。`
    case 'lookup':
      return s.engine === 'D'
        ? e.reason
        : `本地已有 ${r.prefix.local} 个位置。${r.prefix.credit ? '外部命中的 ' + r.prefix.credit + ' 个位置交付后，' : ''}还需计算 ${r.input.length - r.prefix.local - r.prefix.credit} 个。`
    case 'allocate':
      return e.reason
    case 'dispatch':
      return `Scheduler 向 ${p.rankCount} 个执行 Rank 下发块键和页号。KV 数据仍在原处。`
    case 'wait':
      return `调度器预记了 ${s.accounted} 个位置，当前只有 ${s.ready} 个可读。其余 ${s.accounted - s.ready} 个还在等回执。`
    case 'receive':
      if (s.engine === 'D') return e.reason + e.effect
      return s.failed ? e.reason : `已确认前 ${s.ready} 个位置有效，还需前向 ${s.need} 个位置。`
    case 'resume':
      return `R17 回到等待队列，下一次前向从第 ${s.processed + 1} 个位置开始。`
    case 'draft':
      return e.verification
        ? `本轮预留 ${s.scheduled} 个计算位置，按设定接受 ${e.verification.accepted} 个草稿，连同目标模型的结果共确认 ${e.verification.accepted + 1} 个输出。`
        : e.reason
    case 'prefill':
    case 'decode': {
      if (!work) return e.reason
      const w = j.write
      if (!i.scalar) return e.reason
      const writing =
        w && j.writes.length === 1
          ? `新 KV 写入 P${w.ref.id} 的偏移 ${w.from === w.to - 1 ? w.from : w.from + '–' + (w.to - 1)}。`
          : `新 KV 分布在 ${j.writes.length} 页。`
      if (e.kind === 'decode') return `上轮输出的 ID ${s.generated.at(-1)} 成为本轮输入。${writing}`
      const reused = s.failed ? r.prefix.local : r.prefix.local + r.prefix.credit
      if (!work[0]) return `本轮从第一个输入开始计算。${writing}`
      if (s.transferring.length) return `先加载历史 KV，再逐层计算 ${work[1] - work[0]} 个查询。${writing}`
      const computed = Math.max(0, work[0] - reused)
      const origin =
        reused && computed
          ? `缓存命中 ${reused} 个位置，前几轮已算完 ${computed} 个`
          : reused
            ? `直接读取前 ${work[0]} 个位置的缓存`
            : `之前的前向已算完 ${computed} 个位置`
      return `${origin}。${writing}`
    }
    case 'collective':
      return c.tp > 1 ? '各 Rank 汇合本轮计算的部分结果，历史 KV 留在各自的设备上。' : e.reason
    case 'save':
      return e.reason
    case 'sample':
      return `将第 ${s.processed} 行的结果投影到教学词表，取概率最高的候选。`
    case 'first':
    case 'output':
      return s.generated.length < c.output
        ? `ID ${s.generated.at(-1)} 已返回。下一轮会为它生成 KV。`
        : '已达到输出上限，最后一个 ID 不再进入前向。'
    case 'finish':
      return j.saving
        ? `客户端已收到全部输出。后台保存尚未结束，R17 仍持有 ${s.pages.length} 页。`
        : e.reason
    case 'drain':
      return 'Worker 等待保存任务结束，再通知调度器释放 R17 的页引用。'
    case 'release':
      return e.reason
    default:
      return e.reason
  }
}

export function figureTitle(j: Journey) {
  if (j.focus === j.event.focus) return j.event.title
  return (
    (
      {
        pool: '逻辑块与物理页',
        tensor: `L${j.target.layer} 的 ${j.info.kind.name} 张量`,
        attention: `查询 Q${j.target.query + 1} 的注意力分布`,
        bits: j.info.scalar ? 'BF16 的两个字节' : '专用状态页',
        layout: '层与缓存组',
        transfer: 'KV 数据搬运',
      } as Partial<Record<Journey['focus'], string>>
    )[j.focus] ?? focusNames[j.focus]
  )
}
