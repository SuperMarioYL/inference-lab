import { useState, useMemo } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlay,
  Compass,
  Focus,
  Layers3,
  ListTree,
  Move3D,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  ScanEye,
  Settings2,
  SlidersHorizontal,
  X,
  Cpu,
  Layers2,
  Database,
  Workflow,
} from 'lucide-react'
import { clock, layerNames, layers, questions, type Lens } from '../flow/tour'
import type { Journey } from '../flow/useJourney'
import { cases, matchesPreset, modelNames } from '../flow/scenario'
import { consumerOfPage } from './selection'
import { narration } from './copy'
import type { Rig } from './useCamera'
import { phases, trackedPositions, type Focus as StudyFocus } from '../flow/trace'
import { Chips } from '../flow/Setup'
import { seq } from '../atlas/address'
import { pageKey } from '../flow/resources'

type Props = { j: Journey; rig: Rig }

export function Cover({ j, rig, configure }: Props & { configure: () => void }) {
  const c = j.trace.scenario,
    id = c.preset,
    custom = !matchesPreset(c)
  const { local, credit } = j.trace.prefix
  const headline = custom ? `${j.trace.input.length} 个位置，能复用多少？` : questions[id - 1]
  const [line, rest] = headline.split('，')
  const play = () => {
    rig.resume()
    j.startTour()
  }
  return (
    <>
      <div className="cover-title">
        <h1>
          {line}
          {rest && (
            <>
              ，<br />
              {rest}
            </>
          )}
        </h1>
        <p>
          {custom
            ? `${modelNames[c.model]} · TP ${c.tp}，预计本地命中 ${local}，外部命中 ${credit}。`
            : id === 3
              ? '跟随请求 R17，看一份 KV 缓存如何从主机内存进入显存，再被 Attention 读取。'
              : cases[id - 1].desc}
        </p>
      </div>
      <div className="cover-actions">
        <button className="blue-action" onClick={play} aria-label="播放完整讲解">
          <Play fill="currentColor" />
          播放完整讲解 <time>{clock(j.tour.duration)}</time>
        </button>
        {j.tracking.available && (
          <button
            className="teaser"
            onClick={() => {
              rig.resume()
              j.followData()
            }}
          >
            <CirclePlay />
            {j.tracking.duration} 秒跟踪 #{j.target.token + 1}
          </button>
        )}
        <button className="tune" onClick={configure}>
          <Settings2 />
          调整实验条件 <ChevronRight />
        </button>
      </div>
    </>
  )
}
export function CoverFooter({ j, rig }: Props) {
  const id = j.trace.scenario.preset
  const select = (k: number) => {
    j.load(k)
    rig.resume()
  }
  return (
    <div className="cover-controls">
      <div className="carousel">
        <button aria-label="上一个案例" onClick={() => select(id === 1 ? 10 : id - 1)}>
          <ChevronLeft />
        </button>
        <button className="pager-count" onClick={() => j.display('presets')} aria-label="浏览全部案例">
          {String(id).padStart(2, '0')}
          <span> / 10</span>
        </button>
        <button aria-label="下一个案例" onClick={() => select(id === 10 ? 1 : id + 1)}>
          <ChevronRight />
        </button>
      </div>
      <span className="drag-guide">
        <Orbit /> 拖动旋转　滚轮缩放　右键平移
      </span>
      <div>
        <button
          onClick={() => {
            if (!j.spread) rig.look('hardware')
            j.explode(!j.spread)
          }}
        >
          <Box />
          {j.spread ? '收拢' : '拆解'}
        </button>
        <button
          aria-label="视角复位"
          onClick={() => {
            j.explode(false)
            rig.resume()
            j.reposition()
          }}
        >
          <Focus />
          <span>复位</span>
        </button>
      </div>
    </div>
  )
}

const icons = { model: Layers2, execution: Workflow, data: Database, hardware: Cpu }
export function Rail({ j, rig }: Props) {
  const [open, space] = useState(false)
  return (
    <>
      <nav className="camera-rail" aria-label="空间视角">
        <button aria-pressed={rig.lens === 'overview'} onClick={() => rig.look('overview')}>
          <Layers3 />
          全景
        </button>
        {layers.map((layer) => {
          const Icon = icons[layer]
          return (
            <button key={layer} aria-pressed={rig.active === layer} onClick={() => rig.look(layer)}>
              <Icon />
              {layerNames[layer]}
            </button>
          )
        })}
        <i />
        <button aria-pressed={rig.lens === 'side'} onClick={() => rig.look('side')}>
          <Move3D />
          侧视
        </button>
        <button aria-pressed={rig.top} onClick={() => rig.look(rig.active ?? 'data', !rig.top)}>
          <ScanEye />
          俯视
        </button>
        <button
          aria-label="空间设置"
          aria-expanded={open}
          onClick={() => {
            j.pause()
            space(!open)
          }}
        >
          <SlidersHorizontal />
          <span>视图</span>
        </button>
      </nav>
      {open && (
        <div className="view-options">
          <div>
            <b>空间设置</b>
            <button aria-label="关闭视图设置" onClick={() => space(false)}>
              <X />
            </button>
          </div>
          <label>
            层间距{' '}
            <input
              aria-label="层间距"
              type="range"
              min="1.8"
              max="4"
              step=".01"
              value={rig.gap}
              onChange={(e) => rig.adjust(+e.target.value)}
            />
          </label>
          <button
            onClick={() => {
              j.pause()
              j.explode(!j.spread)
            }}
          >
            <Box />
            {j.spread ? '收拢' : '拆解'}硬件
          </button>
          <button onClick={() => j.annotate(!j.annotated)}>
            <ScanEye />
            {j.annotated ? '隐藏' : '显示'}图注
          </button>
          <button
            onClick={() => {
              rig.adjust(2.53)
              j.explode(false)
              rig.resume()
              space(false)
            }}
          >
            <Focus />
            重置构图
          </button>
        </div>
      )}
    </>
  )
}

function inspectionFocus(j: Journey, rig: Rig): StudyFocus {
  if (rig.lens === 'groups') return 'layout'
  if (!rig.camera) return j.event.focus
  if (rig.lens === 'tensor') return 'tensor'
  if (rig.lens === 'network') return 'fleet'
  switch (rig.active) {
    case 'data':
      return 'pool'
    case 'execution':
      return 'engine'
    case 'model':
      return 'attention'
    case 'hardware':
      return 'chip'
    default:
      return j.event.focus
  }
}
export function TourHeading({ j, rig }: Props) {
  const s = rig.selection
  const [title, caption] = narration(j, s)
  const compare = j.b && j.dif
  const scenario = j.trace.scenario
  const status =
    compare && scenario.preset === 5
      ? `${j.trace.plan.groups.length} 组 · ${j.trace.plan.pages} 页 / Rank`
      : compare && scenario.preset === 8
        ? scenario.strategy
        : ''
  return (
    <div className="story-heading">
      <div>
        <h1>{title}</h1>
        <p>{j.notice || caption}</p>
      </div>
      <aside>
        {j.b && (
          <div className="arm-switch">
            <Chips name="切换运行" options={['A', 'B'] as const} value={j.arm} set={(a) => j.switchArm(a)} />
            {compare && (
              <button onClick={j.diverge} aria-label="定位首次分歧">
                {status && <span>{status}</span>}首次分歧 <ArrowRight />
              </button>
            )}
          </div>
        )}
        <button className="reading" onClick={() => j.inspectTour(inspectionFocus(j, rig))}>
          <ListTree />
          精读此步
        </button>
      </aside>
    </div>
  )
}

function Probe({ j, rig }: Props) {
  const { trace: r, target: t, info: i } = j
  const [open, show] = useState(false)
  const last = trackedPositions(r, j.event)
  const [from, to] = j.event.work ?? [0, last]
  const queries =
    to - from <= 96
      ? seq(to - from).map((v) => v + from)
      : seq(24).map((v) => v + Math.max(from, Math.min(to - 24, t.query - 12)))
  const consumer = useMemo(() => open && consumerOfPage(rig.selection), [open, rig.selection])
  const stop = consumer && j.tour.stops.find((s) => s.kind === 'weight' && s.event === consumer)
  function jumpToUse() {
    if (stop) {
      j.seekTour(stop.at)
      j.select({ query: r.input.length - 1 })
      rig.resume()
      show(false)
    }
  }
  return (
    <div className="coordinate-probe">
      <button
        onClick={() => {
          j.pause()
          show(!open)
        }}
        aria-label="追踪坐标"
        aria-expanded={open}
      >
        <span>#{t.token + 1}</span>
        <i>→</i>B{i.block}[{i.slot}]
        {i.ref && (
          <>
            <i>→</i>P{i.ref.id}
          </>
        )}{' '}
        <ChevronDown />
      </button>
      {open && (
        <div className="coordinate-form">
          <div>
            <strong>R17 · 追踪坐标</strong>
            <button onClick={() => show(false)} aria-label="关闭坐标">
              <X />
            </button>
          </div>
          <label>
            关注位置
            <input
              type="number"
              min={1}
              max={last}
              value={t.token + 1}
              onChange={(e) => j.select({ token: Math.min(last, +e.target.value) - 1 })}
            />
          </label>
          <label>
            物理页
            <select
              aria-label="物理页"
              value={i.location ?? ''}
              disabled={!j.event.state.pages.length}
              onChange={(event) => {
                const ref = j.event.state.pages.find((p) => pageKey(p, t.rank) === event.target.value)
                if (!ref) return
                j.select({ ...j.blockTarget(ref.block), group: ref.group })
                rig.look('data')
              }}
            >
              {!i.ref && <option value="">未绑定</option>}
              {j.event.state.pages.map((p) => (
                <option key={pageKey(p, t.rank)} value={pageKey(p, t.rank)}>
                  P{p.id} · G{p.group} B{p.block}
                </option>
              ))}
            </select>
          </label>
          {(['rank', 'group', 'layer', 'head', 'part', 'dim', 'query'] as const).map((key, n) => {
            const choices =
              key === 'query'
                ? queries
                : seq(
                    [
                      r.plan.rankCount,
                      r.plan.groups.length,
                      r.plan.layers,
                      r.plan.heads,
                      r.plan.parts.length,
                      i.kind.width,
                    ][n],
                  )
            if (!choices.includes(t[key])) choices.push(t[key])
            return (
              <label key={key}>
                {['Rank', '缓存组', '模型层', 'KV 头', '分量', '通道', '查询位置'][n]}
                <select value={t[key]} onChange={(e) => j.select({ [key]: +e.target.value })}>
                  {choices.map((v) => (
                    <option value={v} key={v}>
                      {key === 'part'
                        ? r.plan.parts[v].name
                        : key === 'query'
                          ? 'Q' + (v + 1)
                          : ['', 'G', 'L', 'H', '', 'D'][n] + v}
                    </option>
                  ))}
                </select>
              </label>
            )
          })}
          <code>{i.ref ? pageKey(i.ref, t.rank) : i.state}</code>
          <button
            onClick={() => {
              show(false)
              j.display('history')
            }}
          >
            查看全部读写 <ArrowRight />
          </button>
          {stop && (
            <button onClick={jumpToUse}>
              定位 Q{r.input.length} <ArrowRight />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

const drill: Record<Lens, [Lens, string]> = {
  groups: ['data', '查看块表'],
  overview: ['side', '看四层关系'],
  side: ['data', '深入块表'],
  execution: ['data', '深入块表'],
  model: ['attention', '展开注意力'],
  hardware: ['chip', '进入封装'],
  chip: ['data', '查看物理页'],
  network: ['hardware', '查看设备'],
  data: ['tensor', '展开张量'],
  tensor: ['attention', '看使用者'],
  attention: ['tensor', '回到张量'],
}

export function ViewTools({ j, rig }: Props) {
  const [to, label] = drill[rig.lens]
  const shortcut =
    !rig.camera && !j.view.tour?.practice && j.tour.highlight && j.seconds < j.tour.highlight.at
      ? j.tour.highlight
      : null
  const s = rig.selection
  const reader = useMemo(() => (rig.lens === 'tensor' ? consumerOfPage(s) : undefined), [s, rig.lens])
  const stop = reader && j.tour.stops.find((k) => k.event === reader && k.kind === 'weight')
  const inspect = () => {
    if (!stop) return rig.look(to)
    j.seekTour(stop.at)
    j.select({ query: j.trace.input.length - 1 })
    rig.resume()
  }
  return (
    <div className="view-tools">
      {rig.canReturn && (
        <button aria-label="返回上一视角" onClick={rig.back}>
          <ArrowLeft />
          <span>返回</span>
        </button>
      )}
      <Probe j={j} rig={rig} />
      {shortcut ? (
        <button className="drill-in" onClick={() => j.seekTour(shortcut.at)}>
          {shortcut.name}
          <ArrowRight />
        </button>
      ) : (
        <button className="drill-in" onClick={inspect}>
          {stop ? '追到 Q' + j.trace.input.length : rig.lens === 'tensor' ? '看可见范围' : label}
          <ArrowRight />
        </button>
      )}
      <span className="switch-space" />
      <button
        onClick={() => {
          if (rig.camera) rig.resume()
          else rig.look(rig.lens)
        }}
        className="follow-mode"
        aria-pressed={!rig.camera}
      >
        <Compass />
        {rig.camera ? '跟随讲解' : '保持视角'}
      </button>
    </div>
  )
}

export function Transport({ j, rig }: Props) {
  const stops = j.tour.stops,
    current = j.sample.index
  const practice = j.view.tour?.practice
  const end = j.seconds >= j.tour.duration
  const next = stops[current + 1]
  const { kind } = j.sample.cue
  return (
    <footer className="player" data-cue={kind}>
      <div className="chapter-line">
        <time>{clock(j.seconds)}</time>
        <div>
          <input
            type="range"
            aria-label="讲解进度"
            min={0}
            max={j.tour.duration}
            step={0.001}
            value={j.seconds}
            style={{ '--played': (100 * j.seconds) / j.tour.duration + '%' } as React.CSSProperties}
            onChange={(e) => j.seekTour(+e.target.value)}
          />
          {stops.map((stop, i) =>
            stops[i - 1]?.event.phase === stop.event.phase ? null : (
              <i key={i} style={{ left: (100 * stop.at) / j.tour.duration + '%' }} />
            ),
          )}
        </div>
        <time>{clock(j.tour.duration)}</time>
      </div>
      <div className="actions-line">
        <label className="chapters">
          <ListTree />
          <b className="jump-hint">章节</b>
          <span>
            {String(current + 1).padStart(2, '0')} / {stops.length}　{phases[j.event.phase]}
          </span>
          <ChevronDown />
          <select
            aria-label="跳转讲解"
            value={current}
            onChange={(e) => j.seekTour(stops[+e.target.value].at)}
          >
            {stops.map((s, k) => (
              <option key={k} value={k}>
                {String(k + 1).padStart(2, '0')}　{s.kind === s.event.kind ? s.event.title : s.action}
              </option>
            ))}
          </select>
        </label>
        <div className="playback">
          <button aria-label="上一幕" title="上一幕" disabled={current === 0} onClick={() => j.tourStep(-1)}>
            <ChevronLeft />
          </button>
          {end ? (
            <button
              className="blue-action"
              onClick={() => {
                rig.resume()
                j.startTour(true)
              }}
            >
              <RotateCcw />
              自己走一遍
            </button>
          ) : practice ? (
            <button className="blue-action" onClick={() => j.tourStep(1)}>
              {next?.action ?? '完成练习'}
              <ArrowRight />
            </button>
          ) : (
            <button
              className="blue-action"
              onClick={j.toggle}
              aria-label={j.playing ? '暂停讲解' : '继续播放'}
            >
              {j.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
              {j.playing ? '暂停' : '播放'}
            </button>
          )}
          {end || practice ? (
            <button
              aria-label={end ? '重新播放' : '自动播放'}
              title={end ? '重新播放' : '自动播放'}
              onClick={j.toggle}
            >
              <Play />
            </button>
          ) : (
            <button aria-label="下一幕" title="下一幕" onClick={() => j.tourStep(1)}>
              <ChevronRight />
            </button>
          )}
        </div>
        <div className="speed-line">
          <span title="教学模拟，非设备实测">模拟 {j.time.toFixed(3)} ms</span>
          <select aria-label="讲解倍速" value={j.speed} onChange={(e) => j.rate(+e.target.value)}>
            {[0.5, 1, 1.5, 2, 4].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </div>
      </div>
    </footer>
  )
}
