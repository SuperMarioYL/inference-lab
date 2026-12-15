import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Box, Check, Layers, Moon, RotateCcw, ScanSearch, Sun } from 'lucide-react'
import { positionText } from '../debug/input'
import { routeHash } from '../flow/navigation'
import type { RequestTrace } from '../flow/trace'
import type { Journey } from '../flow/useJourney'
import { serverAsset } from '../world/server'
import type { Rig } from '../world/useCamera'
import { Spatial } from './Spatial'
import { webGL } from '../scene/capability'
import { chapters, guideParams, guideView, repeatRuns, start, type GuidePoint } from './story'
import { Scene } from './Scenes'
import { PlaybackProvider, useGuidePlayback } from './Playback'
import './guide.css'

function Header({
  j,
  point,
  replay,
  spatial,
}: {
  j: Journey
  point: GuidePoint
  replay?: RequestTrace
  spatial: boolean
}) {
  const cursor = replay ? guideView(replay, point) : j.view
  function detail(engineering: boolean) {
    const view = engineering ? { ...cursor, walk: undefined } : cursor
    return routeHash(replay ?? j.trace, undefined, 'A', view, false) + '&' + guideParams(point)
  }
  return (
    <header className="guide-head">
      <div className="guide-logo">
        <Layers />
        Inference Lab
      </div>
      <span>
        {spatial ? '3D 入门导览' : webGL ? '图文导览 · 三维模型未载入' : '图文导览 · 浏览器未启用 WebGL 2'}
      </span>
      <a href={detail(false)}>
        <ScanSearch />
        本步详情
      </a>
      {spatial && (
        <a href={detail(true)}>
          <Box />
          工程视图
        </a>
      )}
      <button aria-label="切换主题" onClick={() => j.setLight(!j.light)}>
        {j.light ? <Moon /> : <Sun />}
      </button>
    </header>
  )
}

export function Guide({ j, rig }: { j: Journey; rig: Rig }) {
  const [spatial, setSpatial] = useState(webGL)
  useEffect(() => {
    serverAsset.then((asset) => {
      if (!asset) setSpatial(false)
    })
  }, [])
  function move(point: GuidePoint) {
    rig.resume()
    j.reposition()
    j.guideTo(point)
  }
  const point = j.guide!
  const index = point.chapter
  const final = index === chapters.length - 1
  const current = chapters[index]
  const runs = useMemo(
    () => (final ? repeatRuns(j.trace, point.token) : undefined),
    [j.trace, point.token, final],
  )
  const replay = point.edited ? runs?.changed : runs?.warm
  const flow = useGuidePlayback(j, rig, runs)
  const word = positionText(j.trace, point.token)
  const area = useRef<HTMLDivElement>(null)
  function go(chapter: number) {
    if (chapter < 0 || chapter >= chapters.length || chapter === index) return
    move({ token: point.token, chapter })
  }
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return
    if (
      spatial &&
      e.code === 'Space' &&
      !e.repeat &&
      !(e.target instanceof HTMLElement && e.target.closest('button:focus-visible,a:focus-visible'))
    ) {
      e.preventDefault()
      flow.toggle()
      return
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    go(index + (e.key === 'ArrowRight' ? 1 : -1))
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => key(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    area.current?.scrollTo(0, 0)
  }, [index])
  return (
    <main
      className={'journey debugger guide' + (j.light ? ' light' : '') + (spatial ? ' spatial-guide' : '')}
      data-event={j.event.kind}
      data-op={current.op}
      data-step={j.event.id}
      data-kind={spatial ? flow.beat.kind : undefined}
      data-beat={spatial ? flow.index : undefined}
      data-play={spatial ? flow.mode : undefined}
    >
      <Header j={j} point={point} replay={replay} spatial={spatial} />
      <nav className="guide-progress" aria-label="导览步骤">
        {chapters.map(({ name }, i) => (
          <button
            key={name}
            aria-label={`第${i + 1}步，${name}`}
            aria-current={i === index ? 'step' : undefined}
            data-past={i < index}
            onClick={() => go(i)}
          >
            <b>{i < index ? <Check /> : i + 1}</b>
            <span>{name}</span>
          </button>
        ))}
      </nav>
      <div ref={area} className="guide-scroll">
        {spatial && <Spatial j={j} rig={rig} flow={flow} />}
        <PlaybackProvider value={spatial ? flow : null}>
          <Scene j={j} runs={runs} transfer={spatial ? (flow.beat.task ?? 'ready') : 'ready'} />
        </PlaybackProvider>
      </div>
      <footer className="guide-footer">
        <div className="guide-controls">
          <span>
            <strong>
              第 {index + 1} / {chapters.length} 步
            </strong>
            {index === 0 ? (
              current.name
            ) : (
              <>
                「{word}」#{point.token + 1}
                {j.info.ref && current.op !== 'output' && (
                  <>
                    <ArrowRight />
                    显存 P{j.info.ref.id} 第 {j.info.slot + 1} 格
                  </>
                )}
                {current.op === 'sum' && (
                  <>
                    <ArrowRight />第 {j.target.query + 1} 个位置读取
                  </>
                )}
                {current.op === 'output' && (
                  <>
                    <ArrowRight />
                    生成时继续复用
                  </>
                )}
                {final && (
                  <>
                    <ArrowRight />
                    {point.edited ? '已替换，整块重算' : '已保存，下次可用'}
                  </>
                )}
              </>
            )}
          </span>
          {index === 0 ? (
            <small>点右侧小标题重看一段，点蓝色按钮继续。</small>
          ) : (
            <button className="guide-prev" onClick={() => go(index - 1)}>
              <ArrowLeft />
              上一步
            </button>
          )}
          <button className="guide-next" onClick={() => (final ? move(start) : go(index + 1))}>
            {index === 0 ? current.action + '「' + word + '」' : current.action}{' '}
            {final ? <RotateCcw /> : <ArrowRight />}
          </button>
        </div>
      </footer>
    </main>
  )
}
