import { useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Server,
  Cpu,
  Layers3,
  TrafficCone,
  RotateCcw,
  Plus,
  Minus,
} from 'lucide-react'
import { bytes, clamp, fmt } from '../atlas/address'
import {
  cases,
  resizePeers,
  type Peer,
  configure,
  deployments,
  faults,
  hasWindow,
  isHla,
  isMoe,
  modelNames,
  numbered,
  parallelConstraint,
  planModel,
  split,
  standard,
  strategyConstraint,
  versions,
  type Scenario,
} from './scenario'
import type { Journey } from './useJourney'
import { describePool } from './resources'

type Patch = (p: Partial<Scenario>) => void
type FieldOption = string | number
export function Select<T extends FieldOption>({
  name,
  value,
  options,
  set,
  title,
  locked,
  disabled = false,
}: {
  name: string
  value: T
  options: readonly T[]
  set: (v: T) => void
  title?: (v: T) => string
  locked?: (v: T) => string
  disabled?: boolean
}) {
  return (
    <label className="req-option">
      <span>{name}</span>
      <span className="req-select">
        <select
          aria-label={name}
          disabled={disabled}
          value={value}
          onChange={(e) => {
            const o = options.find((item) => String(item) === e.target.value)
            if (o !== undefined) set(o)
          }}
        >
          {options.map((o) => {
            const reason = locked?.(o)
            return (
              <option value={o} key={o} disabled={!!reason} title={reason}>
                {title ? title(o) : o}
                {reason ? ' · 不适用' : ''}
              </option>
            )
          })}
        </select>
        <ChevronDown />
      </span>
    </label>
  )
}
export function Numeric({
  name,
  value,
  set,
  min = 1,
  max,
  unit = '',
  disabled = false,
}: {
  name: string
  value: number
  min?: number
  max: number
  unit?: string
  disabled?: boolean
  set: (v: number) => void
}) {
  const [draft, change] = useState<string | null>(null)
  function commit() {
    if (draft === null) return
    const n = draft.trim() && Number.isFinite(+draft) ? clamp(+draft, min, max) : value
    change(null)
    if (n !== value) set(n)
  }
  return (
    <label className="req-option">
      <span>{name}</span>
      <span className="req-num">
        <button
          disabled={disabled || value <= min}
          type="button"
          aria-label={'减小' + name}
          onClick={() => set(value - 1)}
        >
          <Minus />
        </button>
        <input
          type="number"
          min={min}
          max={max}
          aria-label={name}
          value={draft ?? String(value)}
          disabled={disabled}
          onChange={(e) => change(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        {unit && <small>{unit}</small>}
        <button
          disabled={disabled || value >= max}
          type="button"
          aria-label={'增加' + name}
          onClick={() => set(value + 1)}
        >
          <Plus />
        </button>
      </span>
    </label>
  )
}
export function Chips<T extends FieldOption>({
  name,
  value,
  options,
  set,
  title,
  locked,
}: {
  name: string
  value: T
  options: readonly T[]
  set: (v: T) => void
  title?: (v: T) => string
  locked?: (v: T) => string
}) {
  return (
    <div className="req-chips" role="group" aria-label={name}>
      {options.map((o) => (
        <button
          type="button"
          key={o}
          aria-pressed={o === value}
          title={locked?.(o) || undefined}
          disabled={!!locked?.(o)}
          onClick={() => set(o)}
        >
          {title ? title(o) : o}
        </button>
      ))}
    </div>
  )
}
export function Toggle({ name, on, change }: { name: string; on: boolean; change: () => void }) {
  return (
    <button className="req-toggle" role="switch" aria-checked={on} onClick={change}>
      {name}
      <i />
    </button>
  )
}
function TokenEditor({ s, update }: { s: Scenario; update: Patch }) {
  const [draft, set] = useState('')
  const items = draft
    .split(/[\s，,]+/u)
    .filter(Boolean)
    .map(Number)
  const ok =
    items.length > 0 &&
    items.length <= 4096 &&
    items.every((n) => Number.isInteger(n) && n >= 0 && n <= 2147483647)
  return (
    <details className="req-token-input">
      <summary>输入自定义 token ID</summary>
      <textarea
        aria-label="输入 token ID"
        value={draft}
        onChange={(e) => set(e.target.value)}
        placeholder="例如 145, 210, 32, 512"
      />
      <div className="inline-spread">
        <small>{ok ? items.length + ' 个 ID' : '1–4,096 个非负整数'}</small>
        <button disabled={!ok} onClick={() => update({ input: items })}>
          使用这些 ID
        </button>
      </div>
      {s.input.some((id, i) => id !== i + 1) && (
        <>
          <p>已使用自定义序列。链接只记录长度，刷新将恢复顺序 ID。</p>
          <button onClick={() => update({ input: numbered(s.input.length) })}>恢复顺序 ID</button>
        </>
      )}
    </details>
  )
}
function QueueEditor({ s, update }: { s: Scenario; update: Patch }) {
  const [selected, setSelected] = useState(18)
  const peer = s.peers.find((p) => p.id === selected) ?? s.peers[0]
  function edit(changes: Partial<Peer>) {
    const revised = { ...peer, ...changes }
    // A peer already decoding has produced its first ID.
    if (revised.decoding) revised.target = Math.max(2, revised.target)
    update({ peers: s.peers.map((p) => (p === peer ? revised : p)) })
  }
  function resize(count: number) {
    const peers = resizePeers(s.peers, count)
    if (count > s.peers.length) setSelected(peers.at(-1)!.id)
    update({ peers })
  }
  return (
    <>
      <Numeric name="并发请求" value={s.peers.length + 1} max={12} set={(n) => resize(n - 1)} />
      <details className="queue-editor">
        <summary>编辑同批请求</summary>
        <div className="control-stack">
          {peer && (
            <>
              <Select
                name="选择请求"
                value={peer.id}
                options={s.peers.map((p) => p.id)}
                title={(id) => 'R' + id}
                set={setSelected}
              />
              <Chips
                name="初始阶段"
                options={['queue', 'decode']}
                value={peer.decoding ? 'decode' : 'queue'}
                title={(v) => (v === 'decode' ? '已在 Decode' : '等待 Prefill')}
                set={(v) => edit({ decoding: v === 'decode' })}
              />
              <Numeric
                name={'R' + peer.id + ' 输入长度'}
                value={peer.prompt}
                max={4096}
                set={(prompt) => edit({ prompt })}
              />
              <Numeric
                name={'R' + peer.id + ' 输出上限'}
                value={peer.target}
                min={peer.decoding ? 2 : 1}
                max={64}
                set={(target) => edit({ target })}
              />
              <p className="form-note">
                DP{(s.peers.indexOf(peer) + 1) % s.dp}　·　
                {peer.decoding
                  ? '首个结果已返回，下一轮只追加一个位置。'
                  : '从零开始，单轮最多使用 ' + Math.min(s.budget, s.chunk, peer.prompt) + ' 个位置。'}
              </p>
            </>
          )}
          <div className="inline-spread">
            <button
              className="subtle"
              disabled={s.peers.length >= 11}
              onClick={() => resize(s.peers.length + 1)}
            >
              <Plus />
              添加请求
            </button>
            {peer && (
              <button className="subtle" onClick={() => update({ peers: s.peers.filter((p) => p !== peer) })}>
                <Minus />
                移除 R{peer.id}
              </button>
            )}
          </div>
        </div>
      </details>
    </>
  )
}
const descriptors = [
  { title: '部署与模型', Icon: Server },
  { title: '推理与并行', Icon: Cpu },
  { title: '请求与负载', Icon: TrafficCone },
  { title: '缓存与存储', Icon: Layers3 },
]
export function Form({
  s,
  update,
  compact = false,
  start = 0,
}: {
  s: Scenario
  update: Patch
  compact?: boolean
  start?: number
}) {
  const [index, setIndex] = useState(start)
  const p = planModel(s)
  const n = Math.floor(s.input.length / s.block)
  const single = s.deployment === 'single'
  const standardView = standard(s.model) && p.parts[0].name === 'K'
  const specReason = strategyConstraint(s.model, 'Layerwise')
  const splitReason = parallelConstraint(s.model, 2)
  const withinHost = (tp: number, pp: number, dp: number) =>
    s.deployment === 'parallel' && tp * pp * dp > 8 ? '单机算例至多 8 个设备' : ''
  const groups = [
    deployments[s.deployment] + ' · ' + modelNames[s.model],
    `TP ${s.tp}  /  PP ${s.pp}  /  DP ${s.dp}  /  EP ${s.ep}`,
    `${fmt(s.input.length)} → ${s.output}　·　${s.peers.length + 1} 路并发`,
    s.strategy === 'Off' ? '仅 APC' : `${p.connector} · ${s.backend} · ${s.bandwidth} GiB/s`,
  ]
  function tab(k: number, children: ReactNode) {
    const { title, Icon } = descriptors[k]
    return (
      <section className={'req-group' + (index === k ? ' active' : '')}>
        <button
          className="req-section"
          aria-expanded={index === k}
          onClick={() => setIndex(index === k ? -1 : k)}
        >
          <Icon />
          <span>
            {title}
            {index !== k && <small>{groups[k]}</small>}
          </span>
          <ChevronDown />
        </button>
        {index === k && <div className="req-fields">{children}</div>}
      </section>
    )
  }
  return (
    <div className="req-form">
      {tab(
        0,
        <>
          <Select
            name="部署架构"
            value={s.deployment}
            options={Object.keys(deployments) as Scenario['deployment'][]}
            title={(k) => deployments[k]}
            set={(deployment) => update({ deployment })}
          />
          <Select
            name="模型结构"
            value={s.model}
            options={Object.keys(modelNames) as Scenario['model'][]}
            title={(k) => modelNames[k]}
            set={(model) => update({ model })}
          />
          <Chips
            name="设备平台"
            value={s.platform}
            options={['cuda', 'npu'] as const}
            title={(k) => (k === 'cuda' ? 'GPU · CUDA' : 'NPU · Ascend')}
            set={(platform) => update({ platform })}
          />
          {s.model === 'mixed' && (
            <div className="req-pair">
              <Numeric name="全注意力层数" value={s.fa} max={16} set={(fa) => update({ fa })} />
              <Numeric name="滑窗层数" value={s.sw} max={32} set={(sw) => update({ sw })} />
            </div>
          )}
          {hasWindow(s.model) && (
            <Select
              name="滑窗长度"
              value={s.window}
              options={[128, 256, 512, 1024]}
              set={(window) => update({ window })}
            />
          )}
          {split(s.deployment) && (
            <Select
              name="P/D 交接"
              value={s.handoff}
              options={['peer', 'shared'] as const}
              title={(x) => (x === 'peer' ? '独立传输连接器' : 'UCM 共享存储')}
              locked={(x) =>
                x === 'shared' && (!standard(s.model) || s.strategy === 'Off') ? '需要标准 UCM 布局' : ''
              }
              set={(handoff) => update({ handoff })}
            />
          )}
          <p className="form-note">
            {p.layers} 层　·　{p.groups.length} 个缓存组　·　{bytes(p.poolWidth)} / ID / Rank
          </p>
          {specReason && <p className="form-note">{specReason}</p>}
        </>,
      )}
      {tab(
        1,
        <>
          <div className="req-pair">
            <Select
              name="TP"
              options={[1, 2, 4, 8, 16]}
              value={s.tp}
              set={(tp) => update({ tp })}
              disabled={single}
              locked={(v) =>
                v > 8 && s.deployment !== 'cluster' ? '此处至多展示 8 路 TP' : withinHost(v, s.pp, s.dp)
              }
            />
            <Select
              name="PP"
              options={[1, 2, 4]}
              value={s.pp}
              set={(pp) => update({ pp })}
              disabled={single}
              locked={(n) => parallelConstraint(s.model, n) || withinHost(s.tp, n, s.dp)}
            />
            <Select
              name="DP"
              options={[1, 2, 4]}
              value={s.dp}
              disabled={single}
              set={(dp) => update({ dp })}
              locked={(n) => withinHost(s.tp, s.pp, n)}
            />
            <Select
              name="EP"
              options={[1, 2, 4, 8]}
              value={s.ep}
              disabled={single || !isMoe(s.model)}
              set={(ep) => update({ ep })}
              locked={(n) => (n > s.tp * s.dp ? '超过 TP × DP' : '')}
            />
          </div>
          <p className="form-note">
            {s.deployment === 'parallel' && '单机算例 TP × PP × DP ≤ 8。'}
            {single ? '单卡固定为 1。' : splitReason || 'PP 按层等分。'}
            {!isMoe(s.model) ? '当前为非专家算例，EP 固定为 1。' : 'EP 在 TP × DP 域内划分专家。'}
          </p>
          <Select
            name="块长"
            value={s.block}
            options={isHla(s.model) || s.model === 'v4' ? [s.block] : [4, 16, 32, 64, 128, 256]}
            set={(block) => update({ block })}
          />
          <Numeric
            name="Token 预算"
            min={4}
            max={2048}
            value={s.budget}
            set={(budget) => update({ budget })}
          />
          <Numeric
            name="Prefill 分块"
            min={4}
            max={2048}
            value={s.chunk}
            set={(chunk) => update({ chunk })}
          />
          <Numeric
            name="KV 池 / Rank"
            min={4}
            max={8192}
            value={s.poolMiB}
            unit="MiB"
            set={(poolMiB) => update({ poolMiB })}
          />
          <Numeric
            name="互联带宽"
            min={1}
            max={400}
            value={s.network}
            unit="GiB/s"
            set={(network) => update({ network })}
          />
          <Numeric
            name="参考计算成本"
            max={150}
            value={s.computeUs}
            unit="μs"
            set={(computeUs) => update({ computeUs })}
          />
          {standardView && (
            <>
              <Select
                name="页内次序"
                options={['NHD', 'HND'] as const}
                value={s.order}
                set={(order) => update({ order })}
              />
              <Select
                name="K/V 视图"
                options={['kv-first', 'split-view', 'fused'] as const}
                value={s.packing}
                title={(o) => ({ 'kv-first': '分离', 'split-view': '交错双视图', fused: '融合' })[o]}
                set={(packing) => update({ packing })}
              />
            </>
          )}
        </>,
      )}
      {tab(
        2,
        <>
          {compact ? (
            <p className="form-note">锁定相同的 {s.input.length} 个输入 ID，保留当前关注位置。</p>
          ) : (
            <>
              <Numeric
                name="输入长度"
                max={4096}
                value={s.input.length}
                set={(input) => update({ input: numbered(input) })}
              />
              <TokenEditor s={s} update={update} />
            </>
          )}
          <Numeric name="输出长度" value={s.output} max={64} set={(output) => update({ output })} />
          <QueueEditor s={s} update={update} />
          {s.deployment !== 'epd' && (
            <Toggle name="多模态输入" on={s.media} change={() => update({ media: !s.media })} />
          )}
          {s.media && (
            <Toggle
              name="Encoder Cache 命中"
              on={s.mediaHit}
              change={() => update({ mediaHit: !s.mediaHit })}
            />
          )}
          <Numeric
            name="保留位置比例"
            max={100}
            value={s.sparse}
            unit="%"
            set={(sparse) => update({ sparse })}
          />
          <Select
            name="草稿长度"
            options={[0, 1, 2, 3, 4]}
            value={s.draft}
            set={(draft) => update({ draft })}
            title={(n) => (n ? n + ' 个' : '关闭')}
          />
          {s.draft > 0 && (
            <Numeric
              name="可接受草稿数"
              min={0}
              max={s.draft}
              value={Math.min(s.accept, s.draft)}
              set={(accept) => update({ accept })}
            />
          )}
        </>,
      )}
      {tab(
        3,
        <>
          <Chips
            name="加载方式"
            options={versions}
            value={s.strategy}
            locked={(k) => strategyConstraint(s.model, k)}
            set={(strategy) => update({ strategy })}
            title={(k) => (k === 'Off' ? '关闭 UCM' : k)}
          />
          {specReason && <p className="form-note">{specReason}</p>}
          <Numeric name="HBM 驻留块" min={0} max={n} value={s.local} set={(local) => update({ local })} />
          {s.strategy !== 'Off' && (
            <>
              <Numeric
                name="主机驻留块"
                min={0}
                max={n - s.local}
                value={s.host}
                set={(host) => update({ host })}
              />
              <Numeric
                name="后端驻留块"
                min={0}
                max={n - s.local - s.host}
                value={s.disk}
                set={(disk) => update({ disk })}
              />
              <Select
                name="存储后端"
                options={['Posix', '3FS', 'Mooncake'] as const}
                value={s.backend}
                set={(backend) => update({ backend })}
              />
              <Numeric
                name="存储带宽"
                unit="GiB/s"
                max={200}
                value={s.bandwidth}
                set={(bandwidth) => update({ bandwidth })}
              />
              <Select
                name="故障条件"
                options={(Object.keys(faults) as Scenario['fault'][]).filter(
                  (k) =>
                    (k !== 'rank' || s.tp > 1) &&
                    (k !== 'state' || p.groups.length > 1) &&
                    (k !== 'slow' || s.strategy === 'Layerwise'),
                )}
                value={s.fault}
                title={(k) => faults[k]}
                set={(fault) => update({ fault })}
              />
              {['rank', 'missing'].includes(s.fault) && (
                <Numeric
                  name="缺口块号"
                  min={s.local}
                  max={Math.max(s.local, s.local + s.host + s.disk - 1)}
                  value={s.faultBlock}
                  set={(faultBlock) => update({ faultBlock })}
                />
              )}
              {s.fault !== 'none' && s.host + s.disk === 0 && (
                <p className="form-note">当前没有外部驻留块，故障不会触发。</p>
              )}
            </>
          )}
          <p className="form-note">按 HBM、主机、后端顺序预热连续完整块。输入共有 {n} 个完整块。</p>
        </>,
      )}
    </div>
  )
}

export function Setup({ j }: { j: Journey }) {
  const { scenario: s, plan } = j.trace
  const { needed, usable } = describePool(plan, s)
  return (
    <div className="req-setup">
      <div className="req-setup-top">
        <div className="inline-spread">
          <h2>场景配置</h2>
          <button onClick={() => j.load(s.preset)} className="subtle" title="恢复案例预设">
            <RotateCcw /> 恢复预设
          </button>
        </div>
        <button className="req-preset" onClick={() => j.display('presets')}>
          <span>{String(s.preset).padStart(2, '0')}</span>
          {cases[s.preset - 1].name}
          <ChevronsUpDown />
        </button>
      </div>
      <div className="form-scroll">
        <Form key={s.preset} s={s} update={j.edit} />
      </div>
      <div className="req-launch">
        {usable < needed && (
          <small className="capacity-alert">
            可用 {usable} 页，低于估算峰值 {needed} 页，可能等待或终止。
          </small>
        )}
        <button className="tour-config-start" aria-label="发起请求 R17" onClick={j.enter}>
          发起请求 R17 <small>逐步调试</small>
        </button>
        <button className="primary" onClick={() => j.startTour()}>
          播放完整讲解 <ArrowRight />
        </button>
      </div>
    </div>
  )
}

export function Presets({ j }: { j: Journey }) {
  return (
    <div className="req-presets">
      {cases.map((item, i) => {
        const choice = j.trace.scenario.preset === i + 1
        return (
          <button key={item.name} onClick={() => j.load(i + 1)} aria-pressed={choice}>
            <em>{String(i + 1).padStart(2, '0')}</em>
            <span>
              <b>{item.name}</b>
              <small>{item.desc}</small>
            </span>
            {choice ? <Check /> : <ArrowRight />}
          </button>
        )
      })}
    </div>
  )
}
export function CompareSetup({ j }: { j: Journey }) {
  const base = j.trace.scenario
  const [s, set] = useState(base)
  return (
    <>
      <p>以运行 {j.arm} 为起点，固定输入 ID。创建后 A 保持原样，B 使用新条件。</p>
      <div className="req-quick">
        <button onClick={() => set(configure(base, { strategy: 'Off' }))}>仅用 HBM</button>
        <button onClick={() => set(configure(base, { local: 0, host: 0, disk: 0 }))}>全部冷算</button>
        {!strategyConstraint(base.model, 'Layerwise') && (
          <button
            onClick={() =>
              set(configure(base, { strategy: base.strategy === 'Layerwise' ? 'Direct' : 'Layerwise' }))
            }
          >
            {base.strategy === 'Layerwise' ? '整块加载' : '逐层预读'}
          </button>
        )}
        <button
          onClick={() =>
            set(
              configure(base, {
                model: base.model === 'mixed' ? 'full' : 'mixed',
                strategy: 'Off',
                local: 0,
                host: 0,
                disk: 0,
              }),
            )
          }
        >
          {base.model === 'mixed' ? '全注意力' : 'FA + SWA'}
        </button>
        <button
          onClick={() => set(configure(base, { deployment: split(base.deployment) ? 'parallel' : 'pd' }))}
        >
          {split(base.deployment) ? '一体部署' : 'P/D 分离'}
        </button>
        <button
          onClick={() =>
            set(configure(base, { strategy: 'Direct', fault: base.fault === 'none' ? 'fail' : 'none' }))
          }
        >
          {base.fault === 'none' ? '加载失败' : '取消故障'}
        </button>
      </div>
      <Form s={s} compact update={(p) => set(configure(s, p))} />
      <div className="req-confirm">
        <small>
          {deployments[s.deployment]} · {modelNames[s.model]} · {s.strategy} · {faults[s.fault]}
        </small>
        <button className="primary" onClick={() => j.compare(s)}>
          {j.b ? '更新运行 B' : '生成对照 B'} <ArrowRight />
        </button>
      </div>
    </>
  )
}
