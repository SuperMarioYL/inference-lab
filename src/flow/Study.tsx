import { useState } from 'react'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import type { Journey } from './useJourney'
import { configure, matchPrefix } from './scenario'
import { replayKeys } from './inspect'
import { Form, Numeric, Select } from './Setup'
import {
  BlockIdentity,
  EnginePanel,
  MathPanel,
  Mapping,
  Geometry,
  Network,
  TransferPanel,
  Recap,
} from './Inspector'
import type { Study } from './studies'
import { refUrl, topicByRoute } from '../atlas/catalog'
import { lesson } from '../lessons'
import { Sources } from '../atlas/Elements'
import { ModelTools } from '../atlas/Models'
import { LayoutTools } from '../atlas/Layouts'
import { MemoryTools } from '../atlas/Memory'
import { StorageTools } from '../atlas/Storage'
import { IoTools } from '../atlas/IoTools'
import { Integrity, Rollback } from '../atlas/Integrity'
import { Boundary, Critical } from '../atlas/Cases'
import { useAtlas } from '../atlas/useAtlas'
import { Principle, ControlledRun } from './Experiments'
import { seq } from '../atlas/address'
import { Pipeline } from './Pipeline'
import { conditionFor, studyStep } from './studies'

export function ConfigureExperiment({ j }: { j: Journey }) {
  const [s, set] = useState(j.trace.scenario)
  return (
    <>
      <Form s={s} compact={!j.setup} update={(p) => set(configure(s, p))} />
      <div className="req-confirm">
        <small>{j.setup ? '将修改同步到预览' : '当前运行将保留'}</small>
        <button
          className="primary"
          onClick={() => {
            if (j.setup) {
              j.edit(s)
              j.display('')
            } else j.compare(s)
          }}
        >
          {j.setup ? '应用配置' : '生成对照 B'}
        </button>
      </div>
    </>
  )
}
const views = [ModelTools, LayoutTools, MemoryTools, StorageTools, IoTools, Integrity]
function Payload({ j, lab }: { j: Journey; lab: ReturnType<typeof useAtlas> }) {
  const topic = lab.topic!
  const Panel = views[topic.chapter]
  return (
    <div className="atlas study-view" key={lab.revision}>
      <div className="inline-spread study-scope">
        <small>
          {lab.edited && !lab.canApply
            ? '只改变局部推导，未改变执行条件。'
            : lab.independent
              ? '局部条件对照，原请求时间保持不变。'
              : lab.edited
                ? '局部对照草案，未改变原运行。'
                : lab.reference
                  ? '当前使用专用页，下方以标准 GQA 对照解释地址规则。'
                  : j.info.ref
                    ? '沿用 R17 · B' + j.info.block + ' · P' + j.info.ref.id + ' · Rank ' + j.target.rank
                    : '尚无目标页，以下以张量首行推导。'}
        </small>
        <button className="kv-text" onClick={lab.reset}>
          复位
        </button>
      </div>
      {lab.canApply && topic.id !== 6 && (
        <button className="kv-text" onClick={lab.apply}>
          将可用条件应用到对照 B <ArrowUpRight />
        </button>
      )}
      <Panel lab={lab} id={topic.id} />
      <div className="study-notes">
        <h3>如何核对</h3>
        <p>{topic.check}</p>
        <Sources ids={topic.refs} />
      </div>
    </div>
  )
}
function LiveKeys({ j }: { j: Journey }) {
  const { trace: r, target: t, info: i } = j
  const c = r.scenario
  const edited = c.edits[0]
  const index = edited ?? t.token
  const alt = edited === undefined ? index : -1
  const exact = !!replayKeys(r, { ...t, token: 0 }, alt)
  const controls = seq(Math.ceil(r.input.length / c.block))
  const other = matchPrefix({ ...c, edits: alt === -1 ? [] : [alt], rewarmed: false }, r.plan)
  return (
    <section className="live-keys">
      <h3>R17 的完整块键</h3>
      <p>
        每次将父键、本块的 {c.block} 个输入 ID 和额外语义一起哈希。这里只用纯
        ID。页号在分配时才出现，不参与键的生成。
      </p>
      <div className="key-comparison">
        <div>
          <b>块号</b>
          <b>当前请求键</b>
          <b>Rank {t.rank} 存储键</b>
          <b>
            {alt === -1 ? '还原' : '修改'} #{index + 1}
          </b>
        </div>
        {controls.map((b) => {
          const at = { ...t, token: b * c.block }
          const k = replayKeys(r, at)
          const altKey = replayKeys(r, at, alt)
          const note = !k
            ? '尾块'
            : index >= (b + 1) * c.block
              ? '不变'
              : index >= b * c.block
                ? '本块变化'
                : '父键变化'
          const preview = !k ? '未封闭' : altKey ? altKey.rank.slice(0, 8) : '—'
          return (
            <button
              key={b}
              aria-pressed={i.block === b}
              title={note}
              onClick={() => j.select(j.blockTarget(b))}
            >
              <b>B{b}</b>
              <code>{k?.request.slice(0, 8) ?? '—'}</code>
              <code>{k?.rank.slice(0, 8) ?? '—'}</code>
              <span>
                <code>{preview}</code>
                <small>{note}</small>
              </span>
            </button>
          )
        })}
      </div>
      <small>
        {exact
          ? '上表取自固定源码回放，每个键只显示前 8 位。'
          : '该改动没有固定键样本，只推导连续前缀边界。'}
        当前外部额度 {r.prefix.credit}，{alt === -1 ? '还原' : '修改'}后为 {other.credit} 个位置。
      </small>
      <button className="jump-object" onClick={() => j.changeToken(index)}>
        {alt === -1 ? '还原' : '修改'}第 {index + 1} 个 token 并重新查询
      </button>
      <BlockIdentity j={j} />
    </section>
  )
}

export function StudyPanel({ j, item }: { j: Journey; item: Study }) {
  const lab = useAtlas(j)
  const tech = topicByRoute(item.id)
  const liveKeys = tech?.id === 16 && !!replayKeys(j.trace, { ...j.target, token: 0 })
  const core = lesson(item.id)
  const [file, symbol] = core?.src.split('#') ?? []
  const Panel =
    core?.kind === 'metrics'
      ? Recap
      : {
          engine: EnginePanel,
          attention: MathPanel,
          forward: Geometry,
          reduce: Network,
          logits: EnginePanel,
          chip: Network,
          board: Network,
          fleet: Network,
          pool: Mapping,
          layout: Mapping,
          tensor: Geometry,
          bits: Geometry,
          transfer: TransferPanel,
        }[j.focus]
  const alternative = conditionFor(item.id, j.trace.scenario)
  const during = item.kinds.includes(j.event.kind)
  const expected = studyStep(j.trace, item)
  const Case = item.id === 'critical' ? Critical : item.id === 'rollback' ? Rollback : Boundary
  return (
    <section className="study-panel" key={item.id} data-study={item.id}>
      <div className="study-top inline-spread">
        <button className="subtle" onClick={j.back}>
          <ArrowLeft /> 返回请求现场
        </button>
        <small>{item.section}</small>
      </div>
      <article className="study-content">
        <h2>{item.name}</h2>
        <p>
          {liveKeys
            ? '位置 #' +
              (j.target.token + 1) +
              ' 属于 B' +
              j.info.block +
              '。保持其他输入不变，比较请求块键、各 Rank 的存储键和后继块。'
            : item.intro}
        </p>
        <div className="current-caption">
          当前事件　{j.event.title}
          <br />
          {j.event.reason}
          {!during &&
            (item.kinds.includes(expected.kind) ? (
              <button className="jump-object" onClick={() => j.study(item.id, true)}>
                定位到「{expected.title}」
              </button>
            ) : (
              <small>本次运行没有发生这个步骤。可从对照运行中配置相关条件。</small>
            ))}
        </div>
        {alternative && (
          <button className="jump-object" onClick={() => j.compare(alternative)}>
            当前未启用该条件，生成对照 B <ArrowUpRight />
          </button>
        )}
        {liveKeys ? <LiveKeys j={j} /> : tech?.id === 16 && <BlockIdentity j={j} />}
        {j.projection && (
          <div className="req-pair">
            <Numeric
              name="关注位置"
              value={j.target.token + 1}
              max={j.trace.input.length}
              set={(x) => j.select({ token: x - 1 })}
            />
            <Select
              name="模型层"
              value={j.target.layer}
              options={seq(j.trace.plan.layers)}
              title={(l) => 'L' + l}
              set={(layer) => j.select({ layer })}
            />
          </div>
        )}
        {j.trace.scenario.strategy === 'Layerwise' && ['layerLoad', 'prefill'].includes(j.event.kind) && (
          <Pipeline j={j} />
        )}
        {((!tech && !j.projection) || tech?.id === 6 || tech?.id === 10 || tech?.id === 27) && (
          <Panel j={j} />
        )}
        {j.projection && core?.kind === 'metrics' && <Recap j={j} />}
        {j.projection && j.event.kind === 'prefill' && j.target.token < j.event.state.ready && (
          <p className="study-hint">
            关注位置已在有效前缀内。当前分块读取历史
            KV。下方局部推导用于观察该位置的来源，不会把它计入本轮重算。
          </p>
        )}
        {(item.id === 'kv-06' || item.id === 'hybrid' || item.id === 'swa') && (
          <button
            className="jump-object"
            onClick={() =>
              j.compare({ model: j.trace.scenario.model === 'mixed' ? 'full' : 'mixed', strategy: 'Off' })
            }
          >
            保持输入，切换到{j.trace.scenario.model === 'mixed' ? '五层全注意力' : '两层全注意力与三层滑窗'}{' '}
            <ArrowUpRight />
          </button>
        )}
        {core && <Principle j={j} topic={core} />}
        {tech &&
          (liveKeys ? (
            <details className="mini-example">
              <summary>补充算例 · 18 个输入位置，每块 4 个</summary>
              <Payload j={j} lab={lab} />
            </details>
          ) : (
            <Payload j={j} lab={lab} />
          ))}
        {!tech && !core && (
          <div className="atlas study-view">
            <b>固定边界对照 · 128K 输入前缀</b>
            <Case />
          </div>
        )}
        <ControlledRun j={j} id={item.id} />
        {file && (
          <a className="source-anchor" href={refUrl(file)} target="_blank" rel="noreferrer">
            {symbol}
            <ArrowUpRight />
            <small>{file}</small>
          </a>
        )}
      </article>
    </section>
  )
}
