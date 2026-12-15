import {
  ChevronDown,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Focus,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  ScanSearch,
  Sun,
  Video,
} from 'lucide-react'
import { ms } from './trace'
import { seq } from '../atlas/address'
import { legName } from './follow'
import type { Shot } from './useFollow'
import type { Journey } from './useJourney'

type Props = { j: Journey; shot: Shot }

export function FollowButton({ j }: { j: Journey }) {
  if (!j.tracking.available || j.view.study) return null
  const position = j.target.token + 1
  return (
    <button
      className="follow-start"
      onClick={j.followData}
      aria-label={`三维跟拍第 ${position} 个位置`}
      title={`从主机缓存跟随 #${position} 进入显存，观察后续查询`}
    >
      <Video />
      <span>{j.setup ? '跟拍 #' + position : '三维跟拍'}</span>
    </button>
  )
}

function Coordinates({ j, shot: { plan: p } }: Props) {
  const t = p.target
  const from = p.consumer?.work?.[0] ?? t.query
  const end = p.consumer?.work?.[1] ?? t.query + 1
  const first = t.layer - p.k.row
  return (
    <details
      className="follow-coordinates"
      onToggle={(e) => {
        if (e.currentTarget.open) j.tracking.pause()
      }}
    >
      <summary aria-label="跟拍坐标" title="固定输入位置，检查其他层、头或查询">
        <span>
          L{t.layer} · H{t.head} · D{t.dim}
        </span>
        <b>坐标</b>
        <ChevronDown />
      </summary>
      <div>
        <strong>
          #{t.token + 1}　·　Rank {t.rank}
        </strong>
        <label>
          模型层
          <select aria-label="跟拍层" value={t.layer} onChange={(e) => j.select({ layer: +e.target.value })}>
            {seq(p.trace.plan.layersPerStage).map((i) => (
              <option key={i} value={first + i}>
                L{first + i}
              </option>
            ))}
          </select>
        </label>
        <label>
          本地 KV 头
          <select aria-label="跟拍头" value={t.head} onChange={(e) => j.select({ head: +e.target.value })}>
            {seq(p.kg.heads).map((i) => (
              <option key={i} value={i}>
                H{i}
              </option>
            ))}
          </select>
        </label>
        <label>
          通道
          <select aria-label="跟拍通道" value={t.dim} onChange={(e) => j.select({ dim: +e.target.value })}>
            {seq(p.kg.part.width).map((i) => (
              <option key={i} value={i}>
                D{i}
              </option>
            ))}
          </select>
        </label>
        {p.consumer && (
          <label>
            本轮查询
            <select
              aria-label="跟拍查询"
              value={t.query}
              onChange={(e) => j.select({ query: +e.target.value })}
            >
              {seq(end - from).map((i) => (
                <option key={i} value={from + i}>
                  Q{from + i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        <small>固定第 {t.token + 1} 个位置。切换层、头或查询会重新计算这一行。通道决定观察哪个分量。</small>
      </div>
    </details>
  )
}
export function FollowHeader({ j, shot }: Props) {
  const { plan } = shot
  const t = plan.target
  return (
    <div className="follow-header" role="banner">
      <button onClick={j.exitFollow} aria-label={j.followFromHome ? '返回首页' : '返回请求'}>
        <ArrowLeft />
        <span>{j.followFromHome ? '返回首页' : '返回请求'}</span>
      </button>
      <span className="follow-id">
        R17 <i /> <strong>#{t.token + 1}</strong>{' '}
        <span>
          {plan.block}[{plan.k.slot}] → {plan.page}
        </span>
      </span>
      <div>
        <Coordinates j={j} shot={shot} />
        <button onClick={() => j.tracking.recenter()} aria-label="跟拍视角复位" title="恢复跟拍视角">
          <Focus />
          <span>跟随</span>
        </button>
        <button aria-label="图注" aria-pressed={j.annotated} onClick={() => j.annotate(!j.annotated)}>
          <ScanLine />
          图注
        </button>
        <button aria-label="切换主题" onClick={() => j.setLight(!j.light)}>
          {j.light ? <Moon /> : <Sun />}
        </button>
      </div>
    </div>
  )
}

function words({ plan: p, frame: f }: Shot) {
  const { block: b, page, wait, row: r, target: t, value, key, q } = p
  const { u, status } = f
  if (u < 0)
    return [
      '先把' + b + '读到主机',
      `主机未命中。${p.read?.source} 先将这一块读到 DRAM，下一段才是设备复制。`,
    ]
  if (u < 0.61)
    return [
      `${b} 从主机内存出发`,
      `从偏移 ${p.k.slot} 跟随第 ${t.token + 1} 个位置。UCM 一次加载整块，包含 ${p.trace.scenario.block} 个位置的 KV。`,
    ]
  if (status === 'copying')
    return [
      `${b} 正在拷入 ${page}`,
      `Direct 任务复制 ${p.bytes}。镜头突出 L${t.layer} 的键 K 和值 V，其他层随整块一起传输。`,
    ]
  if (status === 'waiting')
    return [
      `${page} 已拷入，等待回执`,
      `调度器预记 ${wait.state.accounted} 个位置，当前只有 ${wait.state.ready} 个可读。${page} 还不能交给 Attention。`,
    ]
  if (status === 'invalid') return [`回执报告 ${page} 无效`, p.receipt.effect]
  if (u < 3.48)
    return [
      `前 ${p.receipt.state.ready} 个位置可读`,
      `所有必要 Rank 均已交付。R17 还要计算 ${p.receipt.state.need} 个输入位置，${b} 在原页保留。`,
    ]
  if (u < 4.53)
    return [
      `沿 ${page} 展开 L${t.layer}`,
      `按地址展开 ${p.kg.realSegments} 个设备段。L${t.layer} 的键和值${p.kg.nSegments === 1 ? '同在一段' : '分属两段'}，共用页号 ${page}。`,
    ]
  if (u < 5.48)
    return [
      `取出第 ${t.token + 1} 个位置的 K 和 V`,
      `本地头 H${t.head} 的 K 和 V 都在偏移 ${p.k.slot}。点层片可以切换头或通道，原值仍留在 ${page}。`,
    ]
  if (u < 6.52)
    return [
      `${q} 与 ${key} 做点积`,
      `将 ${r!.width} 对通道逐一相乘后求和，再除以 √${r!.width}。点击任一竖条可追踪该通道。`,
    ]
  if (u < 7.46)
    return [
      `${q} 怎样分配权重`,
      `弧上有 ${t.query + 1} 列，柱高代表权重。${r!.scores.filter(Number.isFinite).length} 个有效分数共同决定第 ${t.token + 1} 列的权重。`,
    ]
  return [
    `${value} 对输出的贡献`,
    p.active
      ? `用权重乘以 ${value}[${t.dim}]，再和其他列的贡献相加，得到 O[${t.dim}]。`
      : '这一列被稀疏筛选排除，贡献为零。',
  ]
}

export function FollowTitle({ shot }: { shot: Shot }) {
  const [title, subtitle] = words(shot)
  return (
    <div className="follow-title">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  )
}

export function FollowReadout({ shot }: { shot: Shot }) {
  const { plan: p, frame: f } = shot
  const { block: b, page, kg, vg, row: r, target: t } = p
  const { status, u } = f
  const fmt = (n: number) => n.toLocaleString('en-US')
  let label, data
  if (u < 0) {
    label = '后端读取'
    data = `${p.read!.source} → DRAM　${Math.floor(f.read * 100)}%`
  } else if (status === 'copying') {
    label = 'H2D'
    data = `Rank ${t.rank}　${p.bytes}　·　${(f.load * 100).toFixed(1)}%`
  } else if (status === 'waiting') {
    label = '同批任务'
    data = f.leg ? legName(f.leg) : '等待其余设备'
  } else if (u < 3.48 || status === 'invalid') {
    label = status === 'invalid' ? '已撤销' : '页表'
    data = `G${t.group}　${b} → ${page}@${p.binding.generation}　·　${status === 'invalid' ? '无效' : '槽 ' + p.k.linearSlot}`
  } else if (u < 4.53) {
    label = '设备段'
    data =
      kg.nSegments === 1
        ? `L${t.layer}　段 ${kg.segmentIndex} · K + V`
        : `L${t.layer}　K ${kg.segmentIndex}　V ${vg.segmentIndex}　·　${kg.realSegments} 段`
  } else if (u < 5.48) {
    label = '槽号'
    data = `${p.binding.id} × ${kg.s.block} + ${p.k.slot} = ${p.k.linearSlot}　·　${kg.s.order}`
  } else if (u < 6.52) {
    label = '缩放点积'
    data = `${r!.product.toFixed(5)} / √${r!.width} ≈ ${(r!.product / Math.sqrt(r!.width)).toFixed(6)}`
  } else if (u < 7.46) {
    label = 'Softmax'
    data = p.active
      ? `exp(${(r!.score - r!.max).toFixed(4)}) / ${r!.divisor.toFixed(3)} ≈ ${r!.weight.toFixed(7)}`
      : '筛选后 α = 0'
  } else {
    label = `O[${t.dim}]`
    const contribution = r!.contributions[t.token]
    data = `${contribution.toFixed(7)} + ${(r!.result - contribution).toFixed(7)} ≈ ${r!.result.toFixed(7)}`
  }
  const tip = `视图内偏移　K +${fmt(kg.deviceOffset)} B　V +${fmt(vg.deviceOffset)} B`
  return (
    <div className="follow-result" title={tip}>
      <span>{label}</span> <code>{data}</code>
    </div>
  )
}

export function FollowTimeline({ j, shot: { frame: f, plan: p } }: Props) {
  const control = j.tracking
  return (
    <section className="follow-timeline" aria-label="跟拍时间轴">
      <div className="follow-scale">
        <input
          type="range"
          min={p.first}
          max={p.last}
          step={0.001}
          value={f.u}
          aria-label="跟拍位置"
          aria-valuetext={p.stops[f.step - p.first]?.name}
          onChange={(e) => control.scrub(+e.target.value)}
          style={
            {
              '--follow-progress': ((f.u - p.first) / (p.last - p.first)) * 100 + '%',
            } as React.CSSProperties
          }
        />
        <div>
          {p.stops.map((s) => (
            <button
              key={s.at}
              style={{ left: ((s.at - p.first) / (p.last - p.first)) * 100 + '%' }}
              aria-label={'跟拍到 ' + s.name}
              aria-current={s.at === f.step ? 'step' : undefined}
              onClick={() => control.seek(s.at)}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>
      <div className="follow-transport">
        <button aria-label="重放跟拍" onClick={control.replay}>
          <RotateCcw />
        </button>
        <button aria-label="上一个镜头" disabled={f.u <= p.first} onClick={() => control.step(-1)}>
          <ChevronLeft />
        </button>
        <button
          className="follow-play"
          aria-label={control.moving ? '暂停跟拍' : '播放跟拍'}
          onClick={control.toggle}
        >
          {control.moving ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          <span>{control.moving ? '暂停' : f.u === p.last ? '重播' : '播放'}</span>
        </button>
        <button aria-label="下一个镜头" disabled={f.u >= p.last} onClick={() => control.step(1)}>
          <ChevronRight />
        </button>
        <select aria-label="跟拍速度" value={j.speed} onChange={(e) => j.rate(+e.target.value)}>
          {[0.5, 1, 1.5, 2, 4].map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </select>
        <span className="follow-time" title="模拟请求时刻，镜头在计算展开时冻结时钟">
          模拟 {ms(f.time)}
          {f.status === 'using' && <small> · 展开同一轮前向</small>}
        </span>
        {p.consumer && f.u >= p.last && (
          <button className="follow-inspect" onClick={j.startWalk}>
            继续看生成 <ChevronRight />
          </button>
        )}
        <button className="follow-inspect" title="回到这一时刻的请求图解" onClick={() => j.inspectFollow()}>
          <ScanSearch />
          精读此步
        </button>
      </div>
    </section>
  )
}
