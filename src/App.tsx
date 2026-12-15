import { useEffect, useRef, useState } from 'react'
import {
  Play,
  ArrowLeft,
  ChevronDown,
  Menu,
  ScanLine,
  SlidersHorizontal,
  Layers,
  BookOpen,
  Box,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Expand,
  Focus,
  GitCompareArrows,
  Moon,
  MousePointer2,
  Rotate3D,
  Search,
  Settings2,
  Sun,
  X,
} from 'lucide-react'
import { Workspace } from './debug/Workspace'
import { Guide } from './guide/Guide'
import { GuideLink } from './guide/GuideLink'
import Stage from './scene/Stage'
import { webGL } from './scene/capability'
import { useJourney, type Journey } from './flow/useJourney'
import { ConfigureExperiment, StudyPanel } from './flow/Study'
import { cases, deployments, modelNames, matchesPreset } from './flow/scenario'
import { figureTitle, figureCaption } from './flow/figureText'
import { focusNames, levels, phases, type Focus as Lens } from './flow/trace'
import { studies, findStudies, studyById, stageFor, conditionFor } from './flow/studies'
import { CompareSetup, Presets, Setup, Chips } from './flow/Setup'
import { Inspector } from './flow/Inspector'
import { objectHistory } from './flow/lineage'
import { BlockStrip, Timeline } from './flow/Timeline'
import './flow/flow.css'
import { FollowHeader, FollowButton, FollowTitle, FollowTimeline, FollowReadout } from './flow/FollowControls'
import './flow/plate.css'
import './flow/follow.css'
import { useCamera } from './world/useCamera'
import { Cover, CoverFooter, Rail, Transport, TourHeading, ViewTools } from './world/Console'
import './world/world.css'

function Directory({ j }: { j: Journey }) {
  const [term, search] = useState('')
  const [category, select] = useState('全部')
  const found = findStudies(term).filter((item) => category === '全部' || category === item.category)
  const sections = Array.from(new Set(found.map(stageFor))).sort((a, b) => a - b)
  return (
    <>
      <label className="directory-search">
        <Search />
        <input
          type="search"
          placeholder="搜索原理、事件、源码函数"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <Chips
        name="专题分类"
        value={category}
        set={select}
        options={['全部', '推理原理', '数据专题', '工程案例']}
        title={(k) =>
          k + ' ' + (k === '全部' ? studies.length : studies.filter((s) => s.category === k).length)
        }
      />
      <div className="event-directory">
        {!found.length && <p>没有找到相关专题。试试「分组」「TP」或「加载」。</p>}
        {sections.map((s) => (
          <section key={s}>
            <h3>
              {String(s).padStart(2, '0')}　{phases[s]}
            </h3>
            {found
              .filter((t) => stageFor(t) === s)
              .map((item) => (
                <button key={item.id} onClick={() => j.study(item.id, true)} data-topic={item.id}>
                  <span>{item.name}</span>
                  <small>{conditionFor(item.id, j.trace.scenario) ? '对照' : focusNames[item.focus]}</small>
                  <ChevronRight />
                </button>
              ))}
          </section>
        ))}
      </div>
    </>
  )
}

function History({ j }: { j: Journey }) {
  const steps = objectHistory(j.trace, j.target)
  const current = steps.findLastIndex((s) => s.time <= j.time + 1e-8)
  return (
    <>
      <p>
        R17　·　第 {j.target.token + 1} 个位置　·　B{j.info.block}　·　G{j.target.group}　·　L
        {j.target.layer}　·　Rank {j.target.rank}
      </p>
      <div className="history-list">
        {steps.map((stop, n) => (
          <button
            key={n}
            aria-current={n === current ? 'step' : undefined}
            data-status={n < current ? 'past' : n === current ? 'active' : 'upcoming'}
            onClick={() => j.visit(stop)}
          >
            <code>
              #{String(stop.event.id + 1).padStart(2, '0')}
              <small>{stop.time.toFixed(3)} ms</small>
            </code>
            <span>
              <b>
                {stop.title}
                {n === current && <em>最近状态</em>}
              </b>
              <small>{stop.detail}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
    </>
  )
}
function Overlay({ j }: { j: Journey }) {
  const modal = j.modal
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector('.history-list [aria-current]')?.scrollIntoView({ block: 'center' })
    return () => el.close()
  }, [])
  const titles = {
    presets: '选择请求案例',
    compare: '配置对照运行',
    knowledge: '原理索引',
    help: '如何跟踪一次请求',
    history: '追踪选中位置',
    settings: '查看部署参数',
    '': '',
  }
  return (
    <dialog
      ref={ref}
      className={'req-modal modal-' + modal}
      aria-label={titles[modal]}
      onCancel={(e) => {
        e.preventDefault()
        j.display('')
      }}
      onClick={(e) => {
        if (e.target === ref.current) j.display('')
      }}
    >
      <div>
        <div className="inline-spread modal-head">
          <h2>{modal === 'history' ? `追踪 #${j.target.token + 1} · B${j.info.block}` : titles[modal]}</h2>
          {modal === 'history' && <FollowButton j={j} />}
          <button aria-label="关闭" onClick={() => j.display('')}>
            <X />
          </button>
        </div>
        {modal === 'history' ? (
          <History j={j} />
        ) : modal === 'presets' ? (
          <Presets j={j} />
        ) : modal === 'compare' ? (
          <CompareSetup j={j} />
        ) : modal === 'knowledge' ? (
          <Directory j={j} />
        ) : modal === 'help' ? (
          <div className="req-help">
            <h3>从混合命中开始</h3>
            <p>
              从顶部切换案例。「播放完整讲解」会跟随 R17
              一直到释放。点「直达等待现场」，再点「深入块表」「展开张量」「追到 Q514」，查看同一个第 134 列。
            </p>
            <h3>固定镜头，看时间向前</h3>
            <p>
              拖动旋转，右键拖动平移，滚轮缩放。选择模型、执行、数据或硬件时，实验会暂停。再点播放保留观察角度，点「跟随讲解」恢复自动运镜。空间设置可调节层间距、拆开硬件或隐藏图注。
            </p>
            <h3>追踪同一份数据</h3>
            <p>
              点坐标选择具体的物理页、模型层、头或通道。细实线表示关联，虚线表示控制依赖。只有带有移动数据块或光点的轨迹代表传输任务。抽象结构的距离和厚度不代表真实硬件尺寸。
            </p>
            <h3>按自己的节奏重走</h3>
            <p>
              空格播放或暂停，方向键切换讲解片段。「精读此步」打开当前事件的计算、原理和源码。「时序」展示四条执行轨道，返回上一级回到刚才的镜头。讲解结束可点「自己走一遍」，逐步选择提示的目标。
            </p>
            <h3>改变一个条件</h3>
            <p>
              对照运行保留 A，重新计算
              B。定位首次分歧，切换运行时以同类事件和输入位置对齐。两者无需经过完全相同的步骤。
            </p>
            <h3>读数范围</h3>
            <p>
              这是固定版本的离线教学模拟。设备和软件以实体与解释层区分。计时采用模型估算，前向按 32 层 TP 2
              的参考成本缩放。主机到设备 32 GiB/s，写入按读取带宽的一半估算。合成数值与 token
              不代表模型预测。链接不含文件与自定义输入内容。
            </p>
            <small>vLLM v0.34.0　·　UCM 46302684　·　vLLM Ascend 65e344f91</small>
          </div>
        ) : (
          <ConfigureExperiment j={j} />
        )}
      </div>
    </dialog>
  )
}

function Header({ j, home, exit }: { j: Journey; home: boolean; exit: () => void }) {
  const s = j.trace.scenario
  return (
    <div className="journey-header">
      <button
        aria-label="场景配置"
        className="journey-brand"
        onClick={() => (home ? j.display('presets') : exit())}
      >
        <span>
          <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path d="M16 2 31 9 16 16 1 9Z" fill="currentColor" />
            <path
              d="M2 14.5 16 21.1 30 14.5M2 20.6 16 27.2 30 20.6"
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinejoin="round"
            />
          </svg>
          vLLM <em>×</em> UCM
        </span>
      </button>
      <i />
      {home || j.touring ? (
        <>
          <button className="case-button" aria-label="选择案例" onClick={() => j.display('presets')}>
            <span>{cases[s.preset - 1].name}</span>
            <span className="compact-case">
              {s.preset === 10 ? '多模态' : s.preset === 5 ? '模型对照' : cases[s.preset - 1].name}
            </span>
            <ChevronDown />
          </button>
          {j.touring && (
            <button className="run-id" aria-label="查看部署参数" onClick={() => j.display('settings')}>
              R17{' '}
              <span>
                {modelNames[s.model]} · TP {s.tp}
              </span>
            </button>
          )}
        </>
      ) : j.setup ? (
        <button className="journey-name" onClick={exit}>
          <ArrowLeft /> 返回实验室
        </button>
      ) : (
        <>
          <button className="return-setup" aria-label="更换场景" title="更换场景" onClick={exit}>
            {matchesPreset(s) ? cases[s.preset - 1].name : '自定义请求'} <ChevronDown />
          </button>
          <button
            className="journey-meta"
            title="查看部署参数"
            aria-label="查看部署参数"
            onClick={() => j.display('settings')}
          >
            <b>R17</b>
            <span>
              {modelNames[s.model]}　TP {s.tp}
            </span>
          </button>
        </>
      )}
      <div className="journey-utilities">
        {(home || j.returnTo) && <GuideLink point={j.returnTo} />}
        <button className="walk-link" onClick={j.startWalk} aria-label="跟着请求计算">
          <Play />
          <span>跟着请求计算</span>
        </button>
        {!j.setup && (
          <button className="contrast" onClick={() => j.display('compare')} aria-label="对照运行">
            <GitCompareArrows />
            <span>{j.b ? '更新对照' : '对照运行'}</span>
          </button>
        )}
        <button onClick={() => j.display('knowledge')} aria-label="原理索引">
          <BookOpen />
          <span>原理索引</span>
        </button>
        <button aria-label="切换主题" title="切换主题" onClick={() => j.setLight(!j.light)}>
          {j.light ? <Moon /> : <Sun />}
        </button>
        <details
          className="head-more"
          onToggle={(e) => {
            if (e.currentTarget.open) j.pause()
          }}
        >
          <summary aria-label="更多选项" title="更多选项">
            <Menu />
          </summary>
          <div onClick={(e) => e.currentTarget.parentElement?.removeAttribute('open')}>
            <button className="compact-walk" onClick={j.startWalk}>
              <Play />
              跟着请求计算
            </button>
            <button onClick={() => j.display('settings')}>
              <Settings2 />
              部署参数
            </button>
            <button aria-label="使用说明" onClick={() => j.display('help')}>
              <CircleHelp /> 使用说明
            </button>
            {document.fullscreenEnabled && (
              <button
                aria-label="全屏"
                onClick={() =>
                  document.fullscreenElement
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen()
                }
              >
                <Expand />
                切换全屏
              </button>
            )}
          </div>
        </details>
      </div>
    </div>
  )
}

function WriteStrip({ j }: { j: Journey }) {
  const { trace: r, event: e, write, target: t } = j
  if (!e.work || !j.info.scalar || !write) return null
  const size = r.scenario.block
  const { from, to, ref } = write
  const [start, end] = e.work
  const sample = end - start > 7 ? `图示 7 / ${end - start} 行` : ''
  return (
    <div className="figure-scale">
      <span>
        Rank {t.rank}　L{t.layer}　H{t.head}
        {sample && <small>　{sample}</small>}
      </span>
      <button
        onClick={() => j.drill('tensor', { token: ref.block * size + to - 1, group: ref.group })}
        title={`查看本轮写入的 P${ref.id}，新写入 ${to - from} 个槽`}
      >
        <span>
          B{ref.block} → P{ref.id}
        </span>
        <i>
          <i style={{ width: (from * 100) / size + '%' }} />
          <b style={{ width: ((to - from) * 100) / size + '%' }} />
        </i>
        {to} / {size} 槽
      </button>
    </div>
  )
}

function SceneTitle({ j }: { j: Journey }) {
  const c = j.trace.scenario,
    e = j.event
  const modified = j.setup && !matchesPreset(c)
  const { local, credit } = j.trace.prefix
  return j.setup ? (
    <div className="preview-heading">
      <div className="inline-spread">
        <h1>{modified ? '自定义请求' : cases[c.preset - 1].name}</h1>
        <div className="preset-pager">
          <button
            title="上一个案例"
            aria-label="上一个案例"
            onClick={() => j.load(c.preset === 1 ? 10 : c.preset - 1)}
          >
            <ChevronLeft />
          </button>
          <button className="pager-count" aria-label="选择案例" onClick={() => j.display('presets')}>
            {String(c.preset).padStart(2, '0')} <span>/ 10</span>
          </button>
          <button
            title="下一个案例"
            aria-label="下一个案例"
            onClick={() => j.load(c.preset === 10 ? 1 : c.preset + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <p>
        {modified
          ? `${deployments[c.deployment]} · 预计本地复用 ${local} 个位置，外部可计入 ${credit} 个。`
          : cases[c.preset - 1].desc}
      </p>
    </div>
  ) : (
    <div className="event-heading">
      <div className="figure-title">
        {j.canReturn && (
          <button onClick={j.back} aria-label="返回上一级" title="返回上一级">
            <ArrowLeft />
          </button>
        )}
        <h1>{figureTitle(j)}</h1>
        <span className="figure-byline">
          {phases[e.phase]}
          <i /> <span>{e.actor}</span>
        </span>
        {j.b && (
          <Chips
            name="切换运行"
            options={['A', 'B'] as const}
            value={j.arm}
            set={(next) => j.switchArm(next)}
          />
        )}
        {j.saving && j.focus !== 'transfer' && (
          <button
            className="background-write"
            aria-label="查看后台写回"
            title={j.saving.summary}
            onClick={() => j.drill('transfer')}
          >
            <span>
              {j.saving.label} 写回　{Math.floor(j.saving.overall * 100)}%
            </span>
            <i style={{ width: 100 * j.saving.overall + '%' }} />
          </button>
        )}
      </div>
      {j.view.study === 'kv-17' && j.byteProbe ? (
        <p className="figure-caption">{j.byteProbe.caption}</p>
      ) : (
        !j.view.study && <p className="figure-caption">{figureCaption(j)}</p>
      )}
    </div>
  )
}

const depthChoices: Lens[] = [
  'fleet',
  'board',
  'engine',
  'pool',
  'layout',
  'transfer',
  'tensor',
  'attention',
  'bits',
]
function Depths({ j }: { j: Journey }) {
  return (
    <details
      className="depth-menu"
      onToggle={(e) => {
        if (e.currentTarget.open) j.pause()
      }}
    >
      <summary title="切换视角" aria-label="切换视角">
        <Layers />
        <span>{focusNames[j.focus]}</span>
        <ChevronDown />
      </summary>
      <div className="depths">
        {depthChoices.map((key) => (
          <button
            key={key}
            aria-current={j.focus === key ? 'step' : undefined}
            onClick={(e) => {
              e.currentTarget.closest('details')?.removeAttribute('open')
              j.drill(key)
            }}
            title={'L' + levels[key] + ' · ' + focusNames[key]}
          >
            <span>L{levels[key]}</span>
            {focusNames[key]}
          </button>
        ))}
      </div>
    </details>
  )
}

function CameraTools({ j }: { j: Journey }) {
  const study = !!j.view.study
  return (
    <div className="camera-tools">
      {j.setup ? (
        webGL && (
          <>
            <FollowButton j={j} />
            <span className="drag-help">
              <MousePointer2 /> 拖动旋转　·　滚轮缩放
            </span>
          </>
        )
      ) : (
        <>
          <button
            className="trace-object"
            onClick={() => j.display('history')}
            aria-label="追踪选中位置"
            title="查看位置的完整生命周期"
          >
            <Search /> 追踪 #{j.target.token + 1}
            <span>
              B{j.info.block}[{j.info.slot}]{j.info.ref ? ' → P' + j.info.ref.id : ''}
            </span>
          </button>
          <FollowButton j={j} />
          <span className="object-condition" title={j.status}>
            {j.status}
          </span>
          {j.canReturn && !study && (
            <button
              className="follow-back"
              title="回到事件"
              aria-label="回到事件"
              onClick={() => j.seek(j.view.step, j.view.fraction)}
            >
              <Rotate3D />
              <span>回到事件</span>
            </button>
          )}
          <Depths j={j} />
          {!study && webGL && (
            <button className="back-space" aria-label="四层视图" onClick={() => j.startTour(false, true)}>
              <Layers />
              四层视图
            </button>
          )}
        </>
      )}
      {webGL && ['board', 'chip', 'fleet'].includes(j.focus) && (
        <button
          onClick={() => {
            j.pause()
            j.explode(!j.spread)
          }}
        >
          <Box />
          {j.spread ? '收拢' : '拆解'}
        </button>
      )}
      {webGL && (
        <button
          aria-label="视角复位"
          title="视角复位"
          onClick={() => {
            j.pause()
            j.reposition()
          }}
        >
          <Focus />
        </button>
      )}
      {j.setup ? (
        <button aria-label="查看部署参数" title="查看部署参数" onClick={() => j.display('settings')}>
          <Settings2 />
        </button>
      ) : (
        <>
          {webGL && (
            <button
              className="notes-toggle"
              title={j.annotated ? '隐藏图注' : '显示图注'}
              aria-pressed={j.annotated}
              aria-label="图注"
              onClick={() => {
                j.pause()
                j.annotate(!j.annotated)
              }}
            >
              <ScanLine />
              图注
            </button>
          )}
          {webGL && !study && (
            <button
              className="panel-trigger"
              aria-label="本步详情"
              aria-expanded={!!j.panel}
              aria-controls="inspector"
              onClick={() => j.inspect(j.panel ? '' : 'data')}
            >
              <SlidersHorizontal />
              详情
            </button>
          )}
        </>
      )}
    </div>
  )
}

export default function App() {
  const j = useJourney()
  const { editing: config, configureSetup: configure } = j
  const home = j.setup && !config && webGL
  const rig = useCamera(j, home)
  function homePage() {
    rig.resume()
    j.explode(false)
    j.toSetup()
    configure(false)
  }
  useEffect(() => {
    if (!j.setup) configure(false)
    // An anchor in the guided world has no equivalent in a standalone diagram.
    if (j.setup || j.guide || j.returnTo) rig.resume()
  }, [j.setup, j.trace.scenario.preset, j.routeEpoch, j.guide?.edited])
  const ref = useRef<HTMLDivElement>(null)
  const shot = j.tracking.shot
  const expanded = studyById(j.view.study)
  const showInspector = !shot && !j.touring && !expanded && !j.setup && (j.panel || !webGL)
  useEffect(() => {
    const dismiss = (e: Event) => {
      for (const menu of document.querySelectorAll(
        'details.head-more[open],details.depth-menu[open],details.follow-coordinates[open]',
      ))
        if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menu.contains(e.target as Node)) {
          menu.removeAttribute('open')
          if (e instanceof KeyboardEvent) e.stopPropagation()
        }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', dismiss, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', dismiss, true)
    }
  }, [])
  useEffect(() => {
    ref.current?.scrollTo(0, 0)
  }, [j.view.step, j.focus, j.view.study, j.arm, j.panel])
  if (j.guide) return <Guide j={j} rig={rig} />
  if (j.view.walk && !j.setup && !j.view.study && !shot)
    return (
      <main
        className={'journey debugger' + (j.light ? ' light' : '')}
        data-arm={j.arm}
        data-event={j.event.kind}
        data-step={j.event.id}
        data-op={j.view.walk}
      >
        <Workspace j={j} key={j.routeEpoch + '-' + j.trace.scenario.preset + '-' + j.arm} />
        {j.modal && <Overlay key={j.modal} j={j} />}
      </main>
    )
  return (
    <main
      data-event={shot ? shot.frame.event.kind : j.setup ? 'setup' : j.event.kind}
      data-arm={j.arm}
      data-step={shot?.frame.event.id ?? j.view.step}
      className={
        'journey' +
        (home ? ' cover' : j.touring ? ' touring' : j.setup ? ' configuring' : '') +
        (j.light ? ' light' : '') +
        (j.setup ? ' in-setup' : ' in-run') +
        (expanded ? ' with-study' : '') +
        (showInspector ? ' with-inspector' : '') +
        (!j.setup && levels[j.focus] >= 2 ? ' analytical' : '') +
        (shot ? ' following' : j.tracks ? ' tracks-visible' : '')
      }
    >
      {shot ? <FollowHeader j={j} shot={shot} /> : <Header j={j} home={home} exit={homePage} />}
      <div className="journey-body">
        <div className="stage-column">
          {home ? (
            <Cover
              j={j}
              rig={rig}
              configure={() => {
                rig.resume()
                configure(true)
              }}
            />
          ) : j.touring ? (
            <TourHeading j={j} rig={rig} />
          ) : shot ? (
            <FollowTitle shot={shot} />
          ) : (
            <SceneTitle j={j} />
          )}
          <Stage j={j} rig={rig} />
          {home ? (
            <CoverFooter j={j} rig={rig} />
          ) : j.touring ? (
            <>
              <Rail j={j} rig={rig} />
              <ViewTools j={j} rig={rig} />
            </>
          ) : shot ? (
            <FollowReadout shot={shot} />
          ) : (
            <>
              {j.focus === 'forward' && !j.view.study && <WriteStrip j={j} />}
              <CameraTools j={j} />
              {j.setup && <BlockStrip j={j} />}
            </>
          )}
        </div>
        {!home && (j.setup || expanded || showInspector) && (
          <div className="right-column" ref={ref} id="inspector">
            {j.setup ? (
              <Setup j={j} />
            ) : expanded ? (
              <StudyPanel key={j.routeEpoch} j={j} item={expanded} />
            ) : (
              <Inspector j={j} />
            )}
          </div>
        )}
      </div>
      {j.touring ? (
        <Transport j={j} rig={rig} />
      ) : shot ? (
        <FollowTimeline j={j} shot={shot} />
      ) : (
        !j.setup && <Timeline j={j} />
      )}
      {j.modal && <Overlay key={j.modal} j={j} />}
    </main>
  )
}
