import { useState } from 'react'
import type { PanelProps } from './Models'
import { alignSpec, allocation, groupPlan, resume, type PageType } from './planning'
import { bytes, fmt, KiB, seq, pageCount } from './address'
import {
  Bench,
  Explain,
  Eq,
  Inline,
  Jump,
  Metrics,
  Pick as Field,
  Scale,
  Segments,
  Sources,
} from './Elements'
import replay from './evidence/hybrid.json'
import lite from './evidence/capacity.json'

function Buckets({
  plan,
  fa,
  sw,
  select,
  pin,
}: {
  plan: ReturnType<typeof groupPlan>
  fa: number
  sw: number
  select: (s: string) => void
  pin: string
}) {
  const input = seq(fa + sw).map((i) => (i < fa ? 'F' + i : 'W' + (i - fa)))
  const output = plan.groups.flatMap((group) => seq(plan.width).map((i) => group[i]))
  const x = (i: number, n: number) => ((i + 0.5) * 1000) / n
  const half = 197 / output.length
  function button(name: string, origin: boolean) {
    return (
      <button
        key={name}
        aria-pressed={name === pin}
        aria-label={(origin ? '输入层 ' : '组内层 ') + name}
        className={name.startsWith('F') ? 'fa' : 'sw'}
        onClick={() => select(name)}
      >
        {name}
      </button>
    )
  }
  return (
    <div className="kv-scroll">
      <div className="kv-buckets" style={{ minWidth: output.length * 47 }}>
        <div>{input.map((name) => button(name, true))}</div>
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          {input
            .toSorted((a, b) => Number(a === pin) - Number(b === pin))
            .map((name) => {
              const left = x(input.indexOf(name), input.length),
                right = x(output.indexOf(name), output.length)
              const selected = name === pin
              return (
                <path
                  key={name}
                  fill={selected ? 'var(--orange)' : name.startsWith('F') ? 'var(--blue)' : 'var(--accent)'}
                  opacity={selected ? 0.78 : 0.27}
                  d={`M${left - half} 0 C${left - half} 58, ${right - half} 42, ${right - half} 100 h${half * 2} C${right + half} 42, ${left + half} 58, ${left + half} 0 Z`}
                />
              )
            })}
        </svg>
        <div>
          {output.map((name, i) =>
            name ? (
              button(name, false)
            ) : (
              <span key={i} className="void">
                缺位
              </span>
            ),
          )}
        </div>
        <div>
          {plan.groups.map((items, i) => (
            <strong key={i} className={items.includes(pin) ? 'current' : ''}>
              G{i}
            </strong>
          ))}
        </div>
      </div>
    </div>
  )
}

function Groups({ lab }: Pick<PanelProps, 'lab'>) {
  const { ps, adjust } = lab
  const fa = ps.fa ?? 2,
    sw = ps.sw ?? 3
  const plan = groupPlan(fa, sw)
  const [pin, setPin] = useState('W2')
  const selected = plan.groups.flat().includes(pin) ? pin : 'F0'
  const group = plan.groups.findIndex((names) => names.includes(selected))
  return (
    <>
      <Bench
        title="从规格桶到块表组"
        caption="上排按 F（全注意力）和 W（滑窗）分桶，下排按块表分组。点选任意层，查看它经过哪条分支。"
      >
        <div className="kv-dual">
          <Scale label="FA 层数" min={1} max={16} value={fa} change={(n) => adjust('fa', n)} />
          <Scale label="SWA 层数" min={1} max={32} value={sw} change={(n) => adjust('sw', n)} />
        </div>
        <Buckets plan={plan} fa={fa} sw={sw} select={setPin} pin={selected} />
        <Metrics
          items={[
            ['目标组宽', plan.width],
            ['块表组数', plan.groups.length],
            ['空位', plan.missing],
            ['当前层', selected + ' → G' + group],
          ]}
        />
        <Eq>
          max = {Math.max(fa, sw)} {Math.max(fa, sw) < 1.5 * Math.min(fa, sw) ? '<' : '≥'} 1.5 × min ={' '}
          {Math.min(fa, sw) * 1.5}　→　group_size = {plan.width}
        </Eq>
        <Explain>
          取 {plan.width} 为组宽。每个桶都分成 ceil(桶内层数 / 组宽) 组，再按步进切片分布索引。{selected} 在
          G{group} 的第 {plan.groups[group].indexOf(selected) + 1}{' '}
          个槽。缺位影响规划宽度，不能据此推断文件里写入了等长补零。
        </Explain>
        <Jump lab={lab} id={8}>
          用这组层数计算池宽度
        </Jump>
      </Bench>
      {lab.canApply && (
        <button className="kv-text" onClick={lab.apply}>
          用这组层数重新执行 R17 →
        </button>
      )}
    </>
  )
}

function PagePolicy() {
  const [kind, select] = useState<PageType>('attention'),
    [size, change] = useState(96)
  const a = alignSpec(kind, size, 128, 128)
  return (
    <Bench
      title="固定最大页 128 KiB，初始块长 128"
      caption="只分析统一页尺寸分支。packed 布局单独规划。此分支不能统一时，调用方还可能尝试全分配回退。"
    >
      <Inline>
        <Segments
          label="缓存类型"
          items={['attention', 'mamba', 'mla'] as const}
          names={(k) => ({ attention: '普通注意力', mamba: '状态页', mla: 'MLA' })[k]}
          value={kind}
          change={select}
        />
        <Field
          label="初始页"
          options={[32, 64, 80, 96, 128]}
          names={(x) => x + ' KiB'}
          selected={size}
          change={change}
        />
      </Inline>
      <div className="kv-allocation">
        <div>
          <span>对齐前</span>
          <div>
            <b style={{ width: (size / 128) * 100 + '%' }}>{size} KiB</b>
          </div>
        </div>
        <div>
          <span>对齐后</span>
          <div>
            {a ? (
              <>
                <b style={{ width: ((128 - a.unused / KiB) / 128) * 100 + '%' }}>{a.tokens} tok</b>
                {a.unused > 0 && (
                  <b className="void" style={{ flex: 1 }}>
                    {a.unused / KiB} KiB
                  </b>
                )}
              </>
            ) : (
              <small>无法直接统一</small>
            )}
          </div>
        </div>
      </div>
      <Explain>
        {a === null
          ? 'MLA 的稀疏查询需要按整行定位。这里不能强行补到任意宽度，先检查其他规划分支。'
          : a.unused
            ? (kind === 'mamba'
                ? '状态大小由卷积和递推状态形状决定，扩大 token 块不会放大状态。'
                : '页宽无法按整数倍放大。') + `当前例在物理页末尾保留 ${bytes(a.unused)}。`
            : size === 128
              ? '两种规格本就等宽。'
              : `放大 ${128 / size} 倍后，token 数变成 ${a.tokens}，可用内容占满整页。`}
      </Explain>
    </Bench>
  )
}

function SharedPool({ lab }: Pick<PanelProps, 'lab'>) {
  const { ps, adjust, a } = lab
  const fa = ps.fa ?? 2,
    sw = ps.sw ?? 3,
    plan = groupPlan(fa, sw)
  const [pages, set] = useState(3),
    [selected, select] = useState(0)
  const owner = selected % plan.groups.length
  const width = plan.width * a.pageBytes
  const used = plan.groups[owner].length * a.pageBytes
  const [packed, setPacked] = useState(0)
  return (
    <>
      <Bench
        title="有张量描述符时如何确定池宽？"
        caption="UCM Lite 的 HBM 估算优先读取规划结果。独立算例中有 8 个物理块 ID，两个描述符分别声明 32 MiB 与 16 MiB。"
      >
        <Segments
          label="描述符"
          items={[0, 1]}
          value={packed}
          change={setPacked}
          names={(i) => (i ? '共享后备 · 非零层步长' : '独立槽 · 层步长全为零')}
        />
        <div className="kv-backing">
          <div>32 MiB</div>
          <div style={{ left: packed ? 0 : '66.666%' }}>16 MiB</div>
        </div>
        <Eq>
          {packed ? 'max(32, 16)' : '(32 + 16)'} MiB / 8 = {bytes(lite.planned[packed])} / ID
        </Eq>
        <p>
          {packed
            ? '两段都从同一后备区域起算，取描述符尺寸的最大值。'
            : '当前每个物理槽都有独立描述符，先将尺寸相加。'}{' '}
          该方法用于估算单 rank 块池容量。总字节须大于零且能被块数整除，否则继续尝试配置推导。
        </p>
        <Jump lab={lab} id={5}>
          查看 GLM 和 Qwen 的配置推导
        </Jump>
      </Bench>
      <Bench
        title="按当前页规格叠放两类组"
        caption="实验只复用所选层的页宽，F 和 W 的层数来自分组实验。选中一个组，让它独占 P7，观察哪些区间会被改作他用。"
      >
        <Inline>
          <Field
            label="FA 层"
            options={seq(16).map((i) => i + 1)}
            selected={fa}
            change={(v) => adjust('fa', v)}
          />
          <Field
            label="SWA 层"
            options={seq(32).map((i) => i + 1)}
            selected={sw}
            change={(v) => adjust('sw', v)}
          />
          <Field
            label="P7 所有者"
            options={seq(plan.groups.length)}
            names={(i) => 'G' + i}
            selected={owner}
            change={select}
          />
        </Inline>
        <div className="kv-allocation kv-owners">
          {plan.groups.map((names, i) => (
            <button key={i} aria-pressed={owner === i} onClick={() => select(i)}>
              <span>
                G{i}
                {i === owner ? ' · P7' : ''}
              </span>
              <div>
                {seq(plan.width).map((j) => (
                  <b key={j} style={{ flex: 1 }} className={names[j] ? '' : 'void'}>
                    {names[j] ?? '—'}
                  </b>
                ))}
              </div>
            </button>
          ))}
        </div>
        <Scale label="每组占用的独立物理块数" min={1} max={12} value={pages} change={set} />
        <Metrics
          items={[
            ['池内每块', bytes(width)],
            ['P7 有效内容', bytes(used)],
            ['请求占用块数', pages * plan.groups.length],
            ['合计占用', bytes(pages * plan.groups.length * width)],
          ]}
        />
        <Explain>
          本例各组从同一后备分配的偏移 0 开始，块宽取各组所需字节的最大值。任意时刻只有一个组拥有物理块
          P7。上图未选中的行只表示另一种可用布局。
        </Explain>
      </Bench>
    </>
  )
}

function Ordering({ lab }: Pick<PanelProps, 'lab'>) {
  const { s, a, choose } = lab
  const [outer, set] = useState(1)
  const pos = allocation(a.pageBytes, a.profile.layers, pageCount, !!outer, s.layer, s.page)
  const left = outer ? s.page : s.layer
  const right = outer ? s.layer : s.page
  const shape = outer ? [pageCount, a.profile.layers] : [a.profile.layers, pageCount]
  return (
    <Bench
      title="一段连续分配，两种遍历顺序"
      caption="此处使用单一描述符、每层每页紧凑的独立规划算例，起点为 0。切换的是后备分配的层次顺序，视图内的元素排列在设备地址实验中单独控制。"
    >
      <Segments
        label="外层次序"
        items={[0, 1]}
        names={(i) => (i ? 'Block-outer' : 'Layer-outer')}
        value={outer}
        change={set}
      />
      <div className="kv-dual">
        <Scale
          label="模型层 L"
          min={0}
          max={a.profile.layers - 1}
          value={s.layer}
          change={(layer) => choose({ layer })}
        />
        <Scale
          label="物理页 P"
          min={0}
          max={pageCount - 1}
          value={s.page}
          change={(page) => choose({ page })}
        />
      </div>
      <div className="kv-blockrows" style={{ gridTemplateColumns: `repeat(${shape[1]},minmax(0,1fr))` }}>
        {seq(shape[0] * shape[1]).map((i) => {
          const l = Math.floor(i / shape[1]),
            r = i % shape[1]
          return (
            <button
              key={i}
              className={left === l ? 'accent' : right === r ? 'every' : ''}
              aria-pressed={l === left && r === right}
              title={`L${outer ? r : l} / P${outer ? l : r}`}
              aria-label={`定位 L${outer ? r : l} P${outer ? l : r}`}
              onClick={() => choose({ layer: outer ? r : l, page: outer ? l : r })}
            />
          )
        })}
      </div>
      <small>按行读取，青色为同一{outer ? '物理块的不同层' : '层的不同块'}，橙色是目标页。</small>
      <Eq>
        offset = {s.layer} × {fmt(pos.layerStride)} + {s.page} × {fmt(pos.blockStride)} = {fmt(pos.offset)}{' '}
        B
      </Eq>
      <Explain>
        {outer
          ? '同一个块内沿层连续。跨物理块需跳过全部层的页。'
          : '同一层按页连续。跨层需要越过这一层的整个页面集合。'}{' '}
        每层整页 {bytes(a.pageBytes)}，文件中的段顺序由打包描述决定。
      </Explain>
    </Bench>
  )
}

function Recovery() {
  const [missing, setMissing] = useState(-1),
    [stateA, setA] = useState(7),
    [stateB, setB] = useState(5)
  const state = resume(missing, stateA, stateB)
  const verified = replay.cases.find(
    (c) => c.missing === missing && c.absent0 === stateA && c.absent1 === stateB,
  )
  function row(name: string, current: number, update: (i: number) => void, all = false) {
    return (
      <div>
        <span>{name}</span>
        {seq(8).map((i) =>
          !all && i % 2 === 0 ? (
            <small key={i}>·</small>
          ) : (
            <button
              key={i}
              aria-label={name + ' 位置 ' + (i + 1) * 128}
              aria-pressed={current !== i}
              className={current === i ? 'void' : i >= state.fa / 128 ? 'after' : ''}
              onClick={() => update(current === i ? -1 : i)}
            >
              {current === i ? '缺失' : (i + 1) * 128}
            </button>
          ),
        )}
      </div>
    )
  }
  return (
    <Bench
      title="同一份历史，两种状态恢复契约"
      caption="FA 每块 128 个位置。HLA 另需两组状态同时满足 256 的共同对齐。FAWA 只需在 FA 上界内找最近的窗口快照。点格子移除或恢复同一行的一个边界。"
    >
      <div className="kv-scroll">
        <div className="kv-recovery">
          {row('FA', missing, setMissing, true)}
          {row('状态 A', stateA, setA)}
          {row('状态 B', stateB, setB)}
          {row('WA', stateA, setA, true)}
        </div>
      </div>
      <small>
        WA 和状态 A 共用缺失位置以方便对比。奇数块末端不是 HLA 候选。暗格超过 FA 的连续命中范围。
      </small>
      <Metrics
        items={[
          ['FA 连续上界', state.fa],
          ['HLA 可恢复', state.hla],
          ['FAWA 可恢复', state.fawa],
        ]}
      />
      <div className="kv-candidates">
        {Object.entries(state.checks).map(([name, steps]) => (
          <div key={name}>
            <b>{name}</b>
            {steps.length ? (
              steps.map((check, i) => (
                <span key={check.end}>
                  {i > 0 && <small>→</small>}
                  <code>{check.end}</code>
                  {check.absent.length ? <strong>缺 {check.absent.join('、')}</strong> : '齐备'}
                </span>
              ))
            ) : (
              <small>没有对齐的候选边界</small>
            )}
          </div>
        ))}
      </div>
      <Explain>
        {state.hla < state.fa
          ? `从 ${state.fa} 向前查，最近的状态交集止于 ${state.hla}。`
          : state.fa
            ? '所有必需状态都在 FA 上界齐备。'
            : '第一个 FA 块已缺失，连续前缀为 0。'}{' '}
        窗口路径可在 {state.fawa} 恢复。数值是匹配边界，尚未扣减模型执行所需的尾部计算。
      </Explain>
      <div className="kv-row">
        <small>
          {verified ? '此组合已由两个固定版本的 UCM 查询方法回放。' : '按相同查询规则在浏览器推导。'}
        </small>
        <button
          className="kv-text"
          onClick={() => {
            setMissing(-1)
            setA(-1)
            setB(-1)
          }}
        >
          补齐全部状态
        </button>
      </div>
    </Bench>
  )
}
export function LayoutTools({ lab, id }: PanelProps) {
  switch (id) {
    case 6:
      return <Groups lab={lab} />
    case 7:
      return <PagePolicy />
    case 8:
      return <SharedPool lab={lab} />
    case 9:
      return <Ordering lab={lab} />
    case 10:
      return (
        <>
          <Recovery />
          <Sources ids={['fawa', 'state']} />
        </>
      )
  }
}
