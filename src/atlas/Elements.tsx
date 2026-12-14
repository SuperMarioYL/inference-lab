import { type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { sources, refUrl, topics } from './catalog'
import { blockSizes, packings, profiles, fmt, seq, type Selection, type Profile } from './address'
import type { Studio } from './useAtlas'

type Option = number | string
export function Pick<T extends Option>({
  label,
  options,
  selected,
  change,
  names,
}: {
  label: string
  options: readonly T[]
  selected: T
  change: (n: T) => void
  names?: (x: T) => string
}) {
  return (
    <label className="kv-pick">
      <span>{label}</span>
      <select
        aria-label={label}
        value={selected}
        onChange={(e) => {
          const item = options.find((x) => String(x) === e.target.value)
          if (item !== undefined) change(item)
        }}
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {names ? names(o) : o}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Scale({
  label,
  min = 0,
  max,
  step = 1,
  value,
  change,
  unit = '',
  valueText,
}: {
  label: string
  min?: number
  max: number
  step?: number
  value: number
  change: (n: number) => void
  unit?: string
  valueText?: string
}) {
  return (
    <label className="kv-scale">
      <span>
        {label}
        <b>{valueText ?? fmt(value) + unit}</b>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(+e.target.value)}
      />
    </label>
  )
}
export function Segments<T extends Option>({
  label,
  items,
  value,
  change,
  names,
}: {
  label: string
  items: readonly T[]
  value: T
  change: (x: T) => void
  names?: (k: T) => string
}) {
  return (
    <div className="kv-options" role="group" aria-label={label}>
      {items.map((k) => (
        <button key={k} aria-pressed={value === k} onClick={() => change(k)}>
          {names ? names(k) : k}
        </button>
      ))}
    </div>
  )
}
export function Switcher({ label, state, click }: { label: string; state: boolean; click: () => void }) {
  return (
    <button role="switch" className="kv-switch" aria-checked={state} onClick={click}>
      <span />
      {label}
    </button>
  )
}

export function Metrics({ items }: { items: [string, ReactNode, string?][] }) {
  return (
    <dl className="kv-values" style={{ gridTemplateColumns: `repeat(${items.length},minmax(0,1fr))` }}>
      {items.map(([label, v, sub]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{v}</dd>
          {sub && <small>{sub}</small>}
        </div>
      ))}
    </dl>
  )
}
export function Sources({ ids }: { ids: string[] }) {
  return (
    <div className="kv-refs">
      {ids.map((id) => {
        const [path, line, symbol] = sources[id]
        return (
          <a
            title={path + '#L' + line + '　' + symbol}
            key={id}
            href={refUrl(path, line)}
            target="_blank"
            rel="noreferrer"
          >
            <span>
              <b>{symbol.split('.').at(-1)}</b>
              <small>
                {path.split('/').at(-1)} · L{line}
              </small>
            </span>{' '}
            <ArrowUpRight />
          </a>
        )
      })}
    </div>
  )
}
export function Explain({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="kv-explain">
      {children}
    </div>
  )
}
export function Eq({ children }: { children: ReactNode }) {
  return <code className="kv-eq">{children}</code>
}
export function Bench({
  children,
  title,
  caption,
  actions,
}: {
  children: ReactNode
  title: string
  caption?: ReactNode
  actions?: ReactNode
}) {
  return (
    <section className="kv-bench">
      <div className="kv-row">
        <h2>{title}</h2>
        {actions}
      </div>
      {caption && <p>{caption}</p>}
      {children}
    </section>
  )
}
export function Inline({ children }: { children: ReactNode }) {
  return <div className="kv-controls">{children}</div>
}
export function Mode({ lab }: { lab: Studio }) {
  return (
    <Segments
      label="传输方式"
      items={['Direct', 'Layerwise'] as const}
      value={lab.s.mode}
      change={(mode) => lab.choose({ mode })}
    />
  )
}
export function Block({ lab }: { lab: Studio }) {
  return (
    <Pick
      label="每块 token"
      options={blockSizes}
      selected={lab.s.block}
      change={(block) => lab.choose({ block })}
    />
  )
}
export function ModelChoice({ lab }: { lab: Studio }) {
  return (
    <Pick
      label="模型"
      options={Object.keys(profiles) as Profile[]}
      selected={lab.s.model}
      change={(model) => lab.choose({ model })}
      names={(k) => profiles[k].name}
    />
  )
}
export function Part({ lab }: { lab: Studio }) {
  return (
    <Segments
      label="缓存分量"
      items={seq(lab.a.parts.length)}
      value={lab.s.part}
      change={(part) => lab.choose({ part })}
      names={(i) => lab.a.parts[i].name}
    />
  )
}
export function PackingChoice({ lab }: { lab: Studio }) {
  return lab.a.profile.arch === 'GQA' ? (
    <Pick
      label="张量组织"
      options={Object.keys(packings) as Selection['kind'][]}
      selected={lab.s.kind}
      change={(kind) => lab.choose({ kind })}
      names={(k) => packings[k]}
    />
  ) : (
    <small>固定分离视图 · 单头</small>
  )
}
export function OrderChoice({ lab }: { lab: Studio }) {
  return lab.a.profile.arch === 'GQA' ? (
    <Segments
      label="页内次序"
      items={['NHD', 'HND'] as const}
      value={lab.s.order}
      change={(order) => lab.choose({ order })}
    />
  ) : null
}
export function Axes({ lab }: { lab: Studio }) {
  const { s, a, choose } = lab
  return (
    <div className="kv-grid kv-axes">
      <Scale
        label="层号 L"
        max={a.profile.layers - 1}
        value={s.layer}
        change={(layer) => choose({ layer })}
      />
      <Scale label="物理页 P" max={a.rows - 1} value={s.page} change={(page) => choose({ page })} />
      <Scale label="页内位置 s" max={s.block - 1} value={s.slot} change={(slot) => choose({ slot })} />
      {a.heads > 1 ? (
        <Scale label="本地头 h" max={a.heads - 1} value={s.head} change={(head) => choose({ head })} />
      ) : (
        <div className="kv-fixed">
          本地头 h <b>0</b>
        </div>
      )}
      <Scale label="通道 d" max={a.part.width - 1} value={s.dim} change={(dim) => choose({ dim })} />
    </div>
  )
}
export function Jump({ lab, id, children }: { lab: Studio; id: number | string; children?: ReactNode }) {
  return (
    <button className="kv-text kv-jump" onClick={() => lab.goto(id)}>
      {children ?? topics[Number(id) - 1].name}
      <ArrowRight />
    </button>
  )
}

export function download(name: string, body: BlobPart) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([body], { type: 'application/octet-stream' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
