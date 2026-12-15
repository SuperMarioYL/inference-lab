import { useMemo, useState } from 'react'
import katex from 'katex'
import { ArrowRight } from 'lucide-react'
import type { Lesson } from '../lessons'
import { cluster, type Params, type Control, type Series } from '../sim/experiments'
import { localWindow } from './projection'
import { fmt, seq } from '../atlas/address'
import { Scale, Pick } from '../atlas/Elements'
import type { Journey } from './useJourney'
import { configure, modelNames, resizePeers, type Scenario } from './scenario'
import { Form } from './Setup'
import { runScenario, metrics } from './trace'

function Chart({ series, index, choose }: { series: Series; index: number; choose: (i: number) => void }) {
  const point = Math.min(series.values.length - 1, index)
  const max = Math.max(1e-8, ...series.values.map(Math.abs))
  return (
    <div className="exp-plot">
      <div className="inline-spread">
        <b>{series.name}</b>
        {point >= 0 && (
          <code>
            {series.labels?.[point] ?? '[' + point + ']'}　{fmt(series.values[point])}
          </code>
        )}
      </div>
      <div>
        {series.values.map((v, i) => (
          <button
            key={i}
            onClick={() => choose(i)}
            aria-label={series.name + ' · ' + i}
            title={String(v)}
            aria-pressed={point === i}
          >
            <i style={{ height: Math.max(1.3, (100 * Math.abs(v)) / max) + '%' }} />
          </button>
        ))}
      </div>
    </div>
  )
}
function Controls({ data, change }: { data: Control[]; change: (n: string, value: number) => void }) {
  return (
    <div className="exp-controls">
      {data.map((c) =>
        c.options ? (
          <Pick
            key={c.name}
            label={c.name}
            options={seq(c.options.length)}
            selected={c.value}
            names={(i) => c.options![i]}
            change={(x) => change(c.name, x)}
          />
        ) : (
          <Scale
            key={c.name}
            label={c.name}
            min={c.min}
            max={c.max}
            value={c.value}
            step={c.step}
            change={(x) => change(c.name, x)}
          />
        ),
      )}
    </div>
  )
}

function Projection({ j, topic }: { j: Journey; topic: Lesson }) {
  const r = j.trace,
    c = r.scenario
  const [params, set] = useState<Params>({})
  const [node, at] = useState(0)
  const tweak = (name: string, n: number) => set({ ...params, [name]: n })
  const { input } = localWindow(r, j.event, j.target)
  if (topic.kind === 'cluster') {
    const paramsForNode = {
      设备数: Math.max(0, [2, 4, 8].indexOf(c.tp)),
      交接路径: c.handoff === 'shared' ? 0 : 1,
      ...params,
    }
    const net = cluster(topic.id, paramsForNode, {
      tokens: input,
      local: r.prefix.local,
      external: r.prefix.credit,
      blocks: r.prefix.sources.map((_, i) => ({ id: i, full: (i + 1) * c.block <= r.input.length })),
    })
    const shown = net.nodes[node] ?? net.nodes[0]
    return (
      <div className="exp-block">
        <h3>通信分解</h3>
        <Controls data={net.controls} change={tweak} />
        <div className="node-buttons">
          {net.nodes.map((n, i) => (
            <button key={i} onClick={() => at(i)} aria-pressed={shown === n}>
              {n.name}
            </button>
          ))}
        </div>
        {shown && (
          <p>
            {shown.role}　{shown.parts.slice(0, 30).join(' · ')}
            {shown.parts.length > 30 ? ' …' : ''}
          </p>
        )}
        <p>{net.result}</p>
        <small>以局部数据演算分发，改变主线的设备数请使用下方条件。</small>
      </div>
    )
  }
  if (['queue', 'logic', 'memory', 'path', 'head', 'chip'].includes(topic.kind)) return null
  if (input.length < 8 && ['blend', 'recompute', 'kvstar', 'esa', 'gsa'].includes(topic.id))
    return <p>这项数值对照至少需要 8 个输入位置。当前输入仅 {input.length} 个，可在场景配置中增加长度。</p>
  if (!j.projection) return null
  const { whole, perf, linked, data: m, left } = j.projection
  const active = m.series[j.point[0]]
  return (
    <div className="exp-block">
      <h3>{perf ? '负载推演' : whole ? '计算位置推演' : '局部原理计算'}</h3>
      <small>
        {perf
          ? '以 R17 的首 token 预算为基准，推演并发服务。下列负载值仅用于对照。'
          : whole
            ? '按当前输入长度与前向量演算。'
            : [
                  'embed',
                  'model',
                  'norm',
                  'residual',
                  'ffn',
                  'logits',
                  'sampling',
                  'flash',
                  'online',
                  'lora',
                  'quant',
                ].includes(topic.id)
              ? '截取 R17 的位置 ' +
                (left + 1) +
                '–' +
                (left + input.length) +
                (linked?'，使用本请求同层的教学值与完整历史。各行独立缩放。':'，用同一权重在窗口内独立计算，不含窗口以外的历史。')
              : '局部教学对照，不修改当前请求或推理计时。'}
      </small>
      {m.formula && (
        <div
          className="formula"
          dangerouslySetInnerHTML={{ __html: katex.renderToString(m.formula, { output: 'mathml' }) }}
        />
      )}
      <Controls data={m.controls} change={j.tune} />
      {active?.values[j.point[1]] !== undefined && (
        <code>
          {active.name}　{j.point[1] + 1}　·　{fmt(active.values[j.point[1]])}
        </code>
      )}
      {m.series.map((row, i) => (
        <Chart
          key={row.name}
          series={row}
          index={j.point[0] === i ? j.point[1] : 0}
          choose={(n) => j.mark([i, n])}
        />
      ))}
      <p>{m.result}</p>
    </div>
  )
}

// Only parameters modeled by the request simulator can create a new trace.
// Keep micro-calculations (e.g. a quantization error) separate from run times.
function advice(id: string, c: Scenario): Partial<Scenario> {
  const inSet = (keys: string) => keys.split(' ').includes(id)
  if (inSet('queue scheduler chunk budget preempt async'))
    return {
      budget: Math.max(8, Math.floor(c.budget / 2)),
      chunk: Math.max(8, Math.floor(c.chunk / 2)),
      peers: resizePeers(c.peers, Math.min(11, c.peers.length + 1)),
    }
  if (inSet('pd epd'))
    return { deployment: id === 'epd' ? 'epd' : 'pd', handoff: c.handoff === 'peer' ? 'shared' : 'peer' }
  if (inSet('fault failure rollback kv-27'))
    return { fault: c.fault === 'none' ? 'fail' : 'none', strategy: 'Direct' }
  if (inSet('hybrid swa kv-06 kv-07 kv-08'))
    return { model: c.model === 'mixed' ? 'full' : 'mixed', strategy: 'Off' }
  if (inSet('mla gqa dsa mha mqa hla fawa kv-05'))
    return {
      model:
        id === 'mla'
          ? 'mla'
          : id === 'dsa'
            ? 'dsa'
            : id === 'fawa'
              ? 'v4'
              : id === 'hla' || id === 'kv-05'
                ? 'glm'
                : 'gqa',
    }
  if (inSet('tp pp dp ep pcp dcp moe collective'))
    return { deployment: 'cluster', tp: c.tp === 2 ? 4 : 2, dp: 2 }
  if (inSet('spec mtp eagle decode')) return { draft: c.draft ? 0 : 3 }
  if (inSet('gsa kvstar esa')) return { sparse: c.sparse === 100 ? 50 : 100 }
  if (inSet('ec')) return { media: true, mediaHit: !c.mediaHit }
  if (inSet('apc hash rank lookup hit hbm share fragment lru'))
    return c.local ? { local: 0, host: 0, disk: 0 } : { local: 1, host: 1, disk: 1 }
  if (inSet('3fs moon ssd dram store transfer compress evict'))
    return {
      backend: id === '3fs' ? '3FS' : id === 'moon' ? 'Mooncake' : 'Posix',
      bandwidth: Math.max(1, Math.round(c.bandwidth / 2)),
    }
  if (inSet('layerwise direct critical'))
    return { strategy: c.strategy === 'Direct' ? 'Layerwise' : 'Direct' }
  if (inSet('prefill tokenizer engine')) return { chunk: Math.max(8, Math.floor(c.chunk / 2)) }
  return { computeUs: c.computeUs === 18 ? 32 : 18 }
}

export function ControlledRun({ j, id }: { j: Journey; id: string }) {
  const [patch, set] = useState(() => advice(id, j.trace.scenario))
  const b = useMemo(() => runScenario(configure(j.trace.scenario, patch)), [j.trace, patch])
  const m = metrics(b)
  const index = ['queue', 'memory', 'tensor', 'head'].includes(id) ? 1 : 2
  return (
    <details className="exp-compare">
      <summary>改变执行条件，沿对照运行继续</summary>
      <Form compact start={index} s={b.scenario} update={(p) => set({ ...patch, ...p })} />
      <div className="exp-impact">
        <b>{modelNames[b.scenario.model]}</b>
        <small>
          对照预计计算 {b.recomputed} 个提示位置，{b.plan.groups.length} 个缓存组，TTFT{' '}
          {m.ttft === null ? '无输出' : fmt(m.ttft) + ' ms'}
        </small>
      </div>
      <button className="primary" onClick={() => j.compare(b.scenario)}>
        生成对照 B <ArrowRight />
      </button>
    </details>
  )
}

export function Principle({ j, topic }: { j: Journey; topic: Lesson }) {
  return <Projection j={j} topic={topic} />
}
