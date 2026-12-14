import { useMemo, type ReactNode } from 'react'
import { X, ArrowDownRight, ArrowRight, ChevronsRight, GitCompareArrows, Rewind, Undo2 } from 'lucide-react'
import { bytes, fmt, hex, bf16String, bytePair, seq } from '../atlas/address'
import { projectedQuery, queryUses } from './access'
import { StepDetail, question, ForwardDetail, ReadoutDetail } from './StepDetail'
import { webGL } from '../scene/capability'
import { Pipeline } from './Pipeline'
import { digest } from '../sim/cache'
import { replayKeys } from './inspect'
import { pageKey } from './resources'
import { hasWindow, modelNames, deployments, faults } from './scenario'
import { trackedPositions, forwardFor, focusNames, ms, metrics, type Focus } from './trace'
import { Chips, Numeric, Select, Toggle } from './Setup'
import type { Journey } from './useJourney'
import { Sources, Scale } from '../atlas/Elements'
import { studyById, eventPrompts, comparisonPreset, eventSources } from './studies'

export function Pair({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="value-row">
      <span>{name}</span>
      <b>{children}</b>
    </div>
  )
}
function Jump({ j, focus, children }: { j: Journey; focus: Focus; children?: ReactNode }) {
  return (
    <button className="jump-object" onClick={() => j.drill(focus)}>
      {children ?? focusNames[focus]} <ArrowRight />
    </button>
  )
}
function StudyLink({ j, id, children }: { j: Journey; id: string; children?: ReactNode }) {
  const item = studyById(id)!
  return (
    <button className="explain-link" onClick={() => j.study(id)}>
      {children ?? item.name} <ArrowDownRight />
    </button>
  )
}
export function Status({ j }: { j: Journey }) {
  const { event: e, trace: r } = j,
    s = e.state
  const c = r.scenario
  const grant = r.prefix
  const forward = forwardFor(r, e)
  const range = forward?.work
  let values: [string, string | number][]
  if (e.kind === 'boot') {
    values = [
      ['层数', r.plan.layers],
      ['KV 组', r.plan.groups.length],
      ['页 / Rank', r.plan.pages],
    ]
  } else if (e.kind === 'entry' || e.kind === 'encode') {
    values = [
      ['输入位置', fmt(r.input.length)],
      ['输出上限', c.output],
      ['并发请求', c.peers.length + 1],
    ]
  } else if (e.kind === 'queue') {
    values = [
      ['本轮预算', c.budget],
      ['R17 分配', s.scheduled],
      ['同副本其他', s.used - s.scheduled],
    ]
  } else if (e.kind === 'lookup' && s.engine !== 'D') {
    values = [
      ['本地命中', grant.local],
      ['外部额度', grant.credit],
      ['预计前向', r.input.length - grant.local - grant.credit],
    ]
  } else if (e.kind === 'allocate') {
    values = [
      ['本轮新增页', s.lastGrant.length],
      ['R17 持有页', s.pages.length],
      ['池内空闲页', Math.max(0, r.plan.pages - 1 - s.occupied)],
    ]
  } else if (e.verification) {
    const { proposed, accepted } = e.verification
    values = [
      ['草稿数量', proposed],
      ['接受草稿', accepted],
      ['确认输出', accepted + 1],
    ]
  } else if (range) {
    values = [
      ['已提交位置', range[0]],
      ['本轮写入', range[1] - range[0]],
      ['提交后边界', range[1]],
    ]
  } else if (e.kind === 'sample') {
    values = [
      ['末行位置', s.processed],
      ['候选数', j.sampled?.candidates.length ?? 0],
      ['选中 ID', j.sampled?.id ?? '—'],
    ]
  } else if (s.generated.length || e.phase === 9) {
    values = [
      ['已生成', s.generated.length + ' / ' + c.output],
      ['已处理位置', s.processed],
      ['持有页', s.pages.length],
    ]
  } else if (e.kind === 'receive' && s.failed) {
    values = [
      ['原记账', s.accounted],
      ['仍有效', s.ready],
      ['无效页', s.invalid.length],
    ]
  } else {
    const loading = !!s.transferring.length
    const pending =
      s.engine === 'D' ? Math.min(r.input.length, s.transferring.length * c.block) : grant.credit
    values = [
      ['调度记账', s.accounted],
      ['已就绪', s.ready],
      [loading ? '待确认位置' : '输入待算', loading ? pending : s.need],
    ]
  }
  return (
    <div className="state-values">
      {values.map(([label, n]) => (
        <div key={label}>
          <small>{label}</small>
          <b>{typeof n === 'number' ? fmt(n) : n}</b>
        </div>
      ))}
    </div>
  )
}

function TokenField({ j }: { j: Journey }) {
  const { trace: r, info: i, target: t, event: e } = j
  const limit = trackedPositions(r, e)
  const count = Math.ceil(limit / r.scenario.block)
  return (
    <div className="inspect-token">
      <Numeric
        name="关注位置"
        min={1}
        max={limit}
        value={t.token + 1}
        set={(n) => j.select({ token: n - 1 })}
      />
      <div className="token-track">
        {count > 10 ? (
          <input
            aria-label="定位逻辑块"
            type="range"
            min={0}
            max={count - 1}
            value={i.block}
            onChange={(e) => j.select(j.blockTarget(Number(e.target.value)))}
          />
        ) : (
          seq(count).map((k) => (
            <button
              key={k}
              className={'token-' + k}
              aria-label={'逻辑块 B' + k}
              aria-pressed={k === i.block}
              onClick={() => j.select(j.blockTarget(k))}
            >
              B{k}
            </button>
          ))
        )}
      </div>
      {t.token < r.input.length && ['pool', 'engine', 'transfer'].includes(j.focus) && (
        <div className="inline-spread token-edit">
          <small>ID {r.input[t.token]}</small>
          <button className="subtle" onClick={() => j.changeToken()}>
            {r.scenario.edits.includes(t.token) ? '还原' : '修改'}第 {t.token + 1} 个 token
          </button>
        </div>
      )}
    </div>
  )
}
function LayerField({ j }: { j: Journey }) {
  return (
    <div className="req-pair">
      <Select
        name="缓存组"
        options={j.trace.plan.groups.map((g) => g.id)}
        title={(id) => 'G' + id + ' · ' + j.trace.plan.groups[id].kind}
        value={j.target.group}
        set={(group) => j.select({ group })}
      />
      <Select
        name="模型层"
        options={seq(j.trace.plan.layers)}
        value={j.target.layer}
        title={(l) => 'L' + l}
        set={(layer) => j.select({ layer })}
      />
    </div>
  )
}
function RankField({ j }: { j: Journey }) {
  return (
    <Select
      name="执行 Rank"
      value={j.target.rank}
      options={seq(j.trace.plan.rankCount)}
      title={(rank) =>
        `R${rank}　PP${Math.floor(rank / j.trace.scenario.tp)} / TP${rank % j.trace.scenario.tp}`
      }
      set={(rank) => j.select({ rank })}
    />
  )
}
export function Geometry({ j }: { j: Journey }) {
  const { trace: r, target: t, info: i } = j
  const p = r.plan
  return (
    <div className="control-stack">
      <TokenField j={j} />
      <LayerField j={j} />
      <RankField j={j} />
      {i.scalar && (
        <>
          <Chips
            name="张量分量"
            value={t.part}
            options={seq(p.parts.length)}
            title={(o) => p.parts[o].name}
            set={(part) => j.select({ part })}
          />
          <div className="req-pair">
            <Select
              name="本地头"
              value={t.head}
              options={seq(p.heads)}
              title={(h) => 'H' + h}
              set={(head) => j.select({ head })}
            />
            <Numeric
              name="通道"
              min={0}
              max={i.kind.width - 1}
              value={t.dim}
              set={(dim) => j.select({ dim })}
            />
          </div>
          <Pair name="所属 KV 头">
            全局 H{i.globalHead} · Rank {t.rank} 的 H{t.head}
          </Pair>
          <Pair name="层内坐标">
            {i.kind.name}[{i.indices.join(', ')}]
          </Pair>
          {i.geometry && <Pair name="跨页步长">{fmt(i.geometry.blockStride)} B</Pair>}
          {i.ref && (
            <Pair name="页内寻址">
              P{i.ref.id} · {i.slot} 号偏移 · 槽 {i.linearSlot}
            </Pair>
          )}
          <Pair name="设备视图内">{i.device === null ? '未映射' : '+' + fmt(i.device) + ' B'}</Pair>
          <Pair name="按布局推导文件偏移">
            {i.fileOffset !== null ? fmt(i.fileOffset) + ' B' : '无通用裸文件'}
          </Pair>
          <p className="mono-callout">
            {i.bits !== null && (
              <>
                BF16　{bytePair(i.bits)}　→　{bf16String(i.bits)}
              </>
            )}
          </p>
          <small>
            示例位模式按坐标合成。{i.usable ? '该位置的 KV 已就绪。' : '设备尚无可用值。'}{' '}
            文件偏移只描述布局，不能证明发起过磁盘读取。
          </small>
          {j.focus !== 'bits' && (
            <Jump j={j} focus="bits">
              拆开两个字节
            </Jump>
          )}
          {i.geometry && (
            <StudyLink j={j} id="kv-17">
              在文件中检查 0x{hex(i.geometry.fileOffset, 8)}
            </StudyLink>
          )}
          <Jump j={j} focus="attention">
            哪些查询使用它？
          </Jump>
        </>
      )}
      {!i.scalar && (
        <>
          <p>
            {i.group.kind === 'State'
              ? '这里保存递推状态和卷积历史，无法将快照解释为逐位置的 K/V 行。'
              : '本页按专用物理规格管理，请按整页与分量描述检查。'}
          </p>
          <StudyLink j={j} id={r.scenario.model === 'v4' ? 'kv-04' : 'kv-05'} />
        </>
      )}
    </div>
  )
}
export function MathPanel({ j }: { j: Journey }) {
  const { target: t, trace: r, info: i } = j
  const row = j.attention
  if (!row)
    return (
      <div className="control-stack">
        <LayerField j={j} />
        <p>这个位置对应专用状态页，不按普通注意力头反解。选中全注意力层或查看该组的存储格式。</p>
        <Jump j={j} focus="layout" />
      </div>
    )
  return (
    <div className="control-stack">
      {projectedQuery(r, j.event, t) ? (
        <p className="math-origin">
          本轮查询 Q{t.query + 1} · {i.visible ? '历史键 #' + (t.token + 1) : '选中位置被掩码排除'}
          。下方展开这一列在整行中的贡献。
        </p>
      ) : (
        <p className="math-origin preview">
          离线行推导 · 当前事件没有执行 Q{t.query + 1}
          。这里可以试算给定位置的可见性和权重，不代表设备此刻能读取这些值。
        </p>
      )}
      <TokenField j={j} />
      <Numeric
        name="查询位置"
        min={1}
        max={trackedPositions(r, j.event)}
        value={t.query + 1}
        set={(query) => j.select({ query: query - 1 })}
      />
      <LayerField j={j} />
      {j.view.study === 'rope' && (
        <>
          <Toggle
            name="按位置旋转 Q 与 K"
            on={row.rope}
            change={() => j.tune('rotation', row.rope ? 0 : 1)}
          />
          <Select
            name="旋转维度对"
            value={row.pair / 2}
            options={seq(row.width / 2)}
            title={(k) => 2 * k + ' / ' + (2 * k + 1)}
            set={(n) => j.select({ dim: n * 2 })}
          />
          <Pair name="相对位置 i − j">{t.query - t.token}</Pair>
          <Pair name="Q 两个分量">
            {row.qPrime
              .slice(row.pair, row.pair + 2)
              .map((n) => n.toFixed(5))
              .join(' , ')}
          </Pair>
          <Pair name="K 两个分量">
            {row.kPrime
              .slice(row.pair, row.pair + 2)
              .map((n) => n.toFixed(5))
              .join(' , ')}
          </Pair>
          <small>
            相邻通道组成一对。把样本视为旋转前的 K，Q、K 各转过位置 × 10000⁻⁽²ᵏᐟᵈ⁾
            弧度。相同位置时，两者同角度旋转，点积保持不变。
          </small>
        </>
      )}
      {j.view.study === 'softmax' && (
        <Scale
          label="注意力温度"
          min={0.25}
          max={3}
          value={row.temperature}
          step={0.25}
          change={(v) => j.tune('softmaxScale', v)}
        />
      )}
      <Pair name="掩码允许的位置">
        {Math.max(1, t.query + 2 - (i.group.window || t.query + 1))} – {t.query + 1}　·　{i.group.kind}
      </Pair>
      <Pair name="点积 / √d">
        {row.product.toFixed(5)} / √{row.width} = {(row.product / Math.sqrt(row.width)).toFixed(6)}
      </Pair>
      <Pair name={'Q' + (t.query + 1) + ' × K' + (t.token + 1)}>
        {!i.visible ? '不可见' : !Number.isFinite(row.score) ? '稀疏跳过' : '可见'}
      </Pair>
      {j.view.study === 'softmax' && (
        <>
          <Pair name="有效行最大值 m">{row.max.toFixed(6)}</Pair>
          <Pair name="∑ exp((s − m) / T)">{row.divisor.toFixed(6)}</Pair>
        </>
      )}
      <Pair name="归一化权重">{row.weight.toFixed(7)}</Pair>
      <Pair name={'第 ' + (t.token + 1) + ' 列贡献'}>{row.contributions[t.token].toFixed(7)}</Pair>
      <Pair name="其余列贡献之和">{(row.result - row.contributions[t.token]).toFixed(7)}</Pair>
      <Pair name={'输出通道 ' + t.dim}>{row.result.toFixed(7)}</Pair>
      <p className="mono-callout">
        softmax((QKᵀ / √{row.width} + M) / {row.temperature}) · V
      </p>
      {r.plan.parts[1]?.name === 'V' && (
        <button className="jump-object" onClick={() => j.drill('bits', { part: 1 })}>
          沿 V[{i.indices.join(', ')}] 反查 BF16 字节 <ArrowRight />
        </button>
      )}
      <small>
        仅展开所选行附近的列，归一化覆盖整条查询行。数值是教学投影，未加载权重。注意力掩码与物理页回收各有条件。
      </small>
      {hasWindow(r.scenario.model) && (
        <Jump j={j} focus="layout">
          查看全注意力与滑窗分组
        </Jump>
      )}
      <Jump j={j} focus="pool">
        回看这个位置的映射
      </Jump>
    </div>
  )
}
export function BlockIdentity({ j }: { j: Journey }) {
  const { trace: r, target: t, info: i } = j
  const keys = replayKeys(r, t)
  const end = (i.block + 1) * r.scenario.block
  return (
    <div className="block-identity">
      <b>B{i.block} · 对象标识</b>
      {keys ? (
        <>
          <dl>
            <dt>父键</dt>
            <dd>{keys.parent}</dd>
            <dt>Scheduler · 请求块键</dt>
            <dd>{keys.request}</dd>
            <dt>Worker · Rank {t.rank} 存储键</dt>
            <dd>{keys.rank}</dd>
          </dl>
          <small>
            固定 RequestHasher 方法在教学命名空间下回放。GQA 的 Rank 0 沿用请求键，其他 Rank
            对请求键再次哈希。
          </small>
          <RankField j={j} />
        </>
      ) : (
        <small>
          {end <= r.input.length
            ? '展示用前缀指纹 ' + digest(r.input.slice(0, end)) + '。复用条件按完整输入 ID 核对。'
            : '该尾块未封闭，尚无完整键。'}
        </small>
      )}
    </div>
  )
}
export function Mapping({ j }: { j: Journey }) {
  const { trace: r, target: t, event: e, info: i } = j
  const groups = r.plan.groups,
    c = r.scenario
  const ref = i.ref
  return (
    <div className="control-stack">
      <TokenField j={j} />
      <LayerField j={j} />
      {j.focus === 'layout' && (
        <>
          <p>
            规划在启动时确定。点选层查看其共享块表。
            {c.model === 'mixed'
              ? c.fa === 2 && c.sw === 3
                ? '规格分桶后按步长 2 切分滑窗层，W0、W2 进入同一个组。'
                : `${c.fa} 层全注意力和 ${c.sw} 层滑窗按规格分桶，桶内按组数做步进切片。`
              : '同一张块表可以服务多层。'}
          </p>
          {groups.map((g) => (
            <button
              className="group-row"
              key={g.id}
              aria-pressed={g.id === t.group}
              onClick={() => j.select({ group: g.id })}
            >
              <b>
                G{g.id} · {g.kind}
              </b>
              <span>
                {g.labels.length > 5 ? g.labels.length + ' 层' : g.labels.join('　')}
                {g.width > g.layers.length ? '　∅' : ''}
              </span>
            </button>
          ))}
          <Pair name="块池宽度 / Rank">{bytes(r.plan.poolWidth)}</Pair>
          <Jump j={j} focus="pool">
            回到 G{t.group} 的块表
          </Jump>
        </>
      )}
      <Pair name={'第 ' + (t.token + 1) + ' 个 token'}>
        B{i.block}　+{i.slot}
      </Pair>
      <Pair name={'G' + t.group + ' 的物理页'}>
        {ref ? 'P' + ref.id + ' · 第 ' + ref.generation + ' 代' : i.state}
      </Pair>
      {ref && (
        <>
          <Pair name="槽号">
            {ref.id} × {c.block} + {i.slot} = {i.linearSlot}
          </Pair>
          <code>{pageKey(ref, t.rank)}</code>
        </>
      )}
      <Pair name="当前状态">
        {i.source} · {e.kind === 'wait' ? j.status : i.state}
      </Pair>
      <Pair name={'查询 ' + (t.query + 1) + ' 能否看到它'}>{i.visible ? '掩码允许' : '掩码排除'}</Pair>
      {j.event.kind === 'lookup' && e.state.engine !== 'D' && (
        <>
          <div className="live-prefix">
            <Pair name="本地复用">{r.prefix.local}</Pair>
            <Pair name="外部可计入">{r.prefix.credit}</Pair>
            <Pair name="预计重算">{r.input.length - r.prefix.local - r.prefix.credit}</Pair>
          </div>
          {c.edits.length > 0 && (
            <p>
              已编辑位置 {c.edits.map((n) => n + 1).join('、')}。从 B
              {Math.floor(Math.min(...c.edits) / c.block)} 起，原前缀不再匹配。
            </p>
          )}
          <BlockIdentity j={j} />
          <StudyLink j={j} id="kv-16">
            追踪父键和外部 BlockId
          </StudyLink>
        </>
      )}
      {r.prefix.checks.length > 0 && e.phase >= 3 && (
        <p>{r.prefix.checks.map((x) => x.end + ' ' + x.reason).join(' → ')}</p>
      )}
      {j.focus !== 'layout' && (
        <Jump j={j} focus="layout">
          为什么有 {groups.length} 张块表？
        </Jump>
      )}
      {ref && (
        <Jump j={j} focus="tensor">
          深入 P{ref.id} · L{t.layer}
        </Jump>
      )}
      {e.state.transferring.length > 0 && (
        <Jump j={j} focus="transfer">
          查看搬运任务
        </Jump>
      )}
    </div>
  )
}

export function TransferPanel({ j }: { j: Journey }) {
  const { info: i, target: t } = j
  const active = j.ops
  const ops = active.filter((op) => op.block === i.block)
  const bytesRead = ops.filter((x) => x.kind === 'read').reduce((n, x) => n + (x.bytes ?? 0), 0)
  const visibleOps = ops.length ? ops : active.slice(0, 4)
  return (
    <div className="control-stack">
      <TokenField j={j} />
      <RankField j={j} />
      <Pair name={'B' + i.block + ' · 来源'}>{i.source}</Pair>
      <Pair name="本步骤读取后端">{bytes(bytesRead)}</Pair>
      <Pair name="当前映射">
        {i.ref ? 'P' + i.ref.id + ' · ' + (j.event.kind === 'wait' ? j.status : i.state) : i.state}
      </Pair>
      {active.length === 0 ? (
        <small>此时没有实际的分片传输，当前显示数据通道的结构。</small>
      ) : (
        <>
          {!ops.length && <small>当前选区没有任务。可选下列同一事件中的其他任务。</small>}
          <div className="operation-list">
            {visibleOps.map((task) => (
              <button key={task.id} aria-pressed={task.id === j.taskId} onClick={() => j.task(task.id)}>
                <span>
                  {task.name}　{bytes(task.bytes ?? 0)}
                  {task.rank === undefined ? ' 合计' : ' / Rank'}
                </span>
                <small>
                  {task.source} → {task.target}　{ms(task.end - task.start)}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      <Jump j={j} focus="pool">
        查看目标页与组
      </Jump>
      <StudyLink j={j} id="kv-21">
        分片与设备段如何对应？
      </StudyLink>
      <Jump j={j} focus="tensor">
        深入 L{t.layer} 的张量
      </Jump>
    </div>
  )
}

export function EnginePanel({ j }: { j: Journey }) {
  const { event: e, trace: r } = j,
    s = e.state
  const job = s.others.find((o) => o.id === j.inspectJob)
  return (
    <div className="control-stack">
      {e.kind === 'entry' ? (
        <>
          <Pair name="输入 ID">
            {r.input.slice(0, 5).join(' ')}
            {r.input.length > 5 ? ' …' : ''}
          </Pair>
          <Pair name="输入 / 输出上限">
            {r.input.length} / {r.scenario.output}
          </Pair>
          <Pair name="排队请求">{r.scenario.peers.length + 1} 个</Pair>
          <TokenField j={j} />
          {job && (
            <p>
              R{job.id} 位于 DP{job.replica}，输入 {job.prompt}，输出 {job.generated}/{job.target}
              ，当前状态为{job.status}。
            </p>
          )}
          <Jump j={j} focus="board">
            查看承载请求的设备
          </Jump>
        </>
      ) : (
        <>
          {e.kind === 'dispatch' && (
            <StudyLink j={j} id="kv-16">
              检查当前块在各 Rank 的存储键
            </StudyLink>
          )}
          <Pair name={'第 ' + s.round + ' 轮预算'}>
            {s.used} / {r.scenario.budget}
          </Pair>
          <div className="job-table">
            <button onClick={() => j.pick('job:17')} aria-pressed={!job}>
              <b>R17</b>
              <span>{s.status}</span>
              <code>{s.scheduled ? '+' + s.scheduled : '本轮 0'}</code>
            </button>
            {s.others.map((o) => (
              <button key={o.id} onClick={() => j.pick('job:' + o.id)} aria-pressed={j.inspectJob === o.id}>
                <b>R{o.id}</b>
                <span>
                  {o.status} · DP{o.replica}
                </span>
                <code>+{o.used}</code>
              </button>
            ))}
          </div>
          {job && (
            <small>
              R{job.id} 处理到 {job.done}，输入 {job.prompt}，输出 {job.generated}/{job.target}。R17
              仍为主请求。
            </small>
          )}
          <Pair name="R17 当前有效边界">{s.ready}</Pair>
          <Pair name="副本 0 已占页">
            {s.occupied} / {Math.max(0, r.plan.pages - 1)}
          </Pair>
          {s.generated.length > 0 && <Pair name="已返回的 ID">{s.generated.join(' ')}</Pair>}
          <Jump j={j} focus="pool">
            跟踪 B{j.info.block} 的映射
          </Jump>
        </>
      )}
    </div>
  )
}

export function Network({ j }: { j: Journey }) {
  const { scenario: c, plan: p } = j.trace
  const sender = j.event.state.senderPages.find((p) => p.group === j.target.group && p.block === j.info.block)
  return (
    <div className="control-stack">
      {j.event.state.engine === 'D' && (
        <>
          <TokenField j={j} />
          <Pair name="交接方式">{c.handoff === 'peer' ? '独立传输连接器' : 'UCM 共享存储'}</Pair>
          {sender && <Pair name="P 端持有">{pageKey(sender, j.target.rank)}</Pair>}
          <Pair name="D 端映射">{j.info.location ?? '未分配'}</Pair>
          <small>
            {sender
              ? '两个实例同时持有本次交接所需的页。页号相同，命名空间不同。'
              : 'D 使用自己的地址，P 端没有继续持有此页。'}
          </small>
        </>
      )}
      {j.nodeName && (
        <div className="network-observation">
          <b>{j.nodeName}</b>
          <p>
            {j.nodeName === 'P'
              ? 'P 实例负责 Prefill，根据本地和外部复用边界决定输入计算范围。'
              : j.nodeName === 'E'
                ? 'E 实例准备媒体特征并发送给 Prefill。'
                : j.nodeName === 'D'
                  ? 'D 端拥有独立的页池和块表。' +
                    (c.handoff === 'peer' ? '从传输连接器接收本次 KV。' : '从共享存储查询兼容的完整块。')
                  : '此处显示其他执行节点。DP 副本处理独立请求，同一 TP 组中的 Rank 协作完成前向。'}
          </p>
          <button className="subtle" onClick={() => j.inspectNode('')}>
            回到当前节点
          </button>
        </div>
      )}
      <Pair name="部署">{deployments[c.deployment]}</Pair>
      <Pair name="模型">{modelNames[c.model]}</Pair>
      <Pair name="TP / PP / DP / EP">{[c.tp, c.pp, c.dp, c.ep].join(' / ')}</Pair>
      <Pair name="每实例执行 Rank">{p.rankCount} / 副本</Pair>
      <Pair name="每个本地头片段">
        {p.heads} 头 × {p.layersPerStage} 层
      </Pair>
      <RankField j={j} />
      {j.event.tasks
        .map((i) => j.trace.tasks[i])
        .filter((t) => ['collective', 'send'].includes(t.kind) && t.bytes)
        .map((t) => (
          <button key={t.id} className="explain-link" onClick={() => j.task(t.id)}>
            {t.name}　{bytes(t.bytes!)}
          </button>
        ))}
      {j.focus === 'fleet' ? (
        <Jump j={j} focus="board">
          进入当前服务器
        </Jump>
      ) : (
        <Jump j={j} focus="engine">
          展开进程与调度器
        </Jump>
      )}
      {j.focus === 'reduce' && (
        <Jump j={j} focus="board">
          查看物理互联
        </Jump>
      )}
      {j.focus === 'board' && (
        <Jump j={j} focus="chip">
          查看 Rank {j.target.rank} 的计算封装
        </Jump>
      )}
      {j.focus === 'chip' && (
        <>
          <p>
            HBM 堆叠和计算核心共享封装基板。模型层依次在核心上执行。裸片数量、引脚和相对尺寸仅为观察示意。
          </p>
          <Jump j={j} focus="pool">
            追踪 HBM 中的页
          </Jump>
        </>
      )}
      {j.event.state.engine === 'D' && j.event.kind === 'handoff' && c.handoff === 'shared' && (
        <Jump j={j} focus="transfer">
          追踪 D 端分块读取
        </Jump>
      )}
      <Jump j={j} focus="layout">
        查看启动时的布局
      </Jump>
    </div>
  )
}

export function Recap({ j }: { j: Journey }) {
  const r = j.trace,
    v = metrics(r),
    s = j.event.state
  const uses = useMemo(() => queryUses(r, j.target), [r, j.target])
  return (
    <div className="control-stack">
      {uses.rounds > 0 && (
        <button className="use-summary" onClick={() => j.display('history')}>
          <b>
            #{j.target.token + 1}　·　L{j.target.layer}　·　{uses.rounds} 轮前向
          </b>
          <span>
            {uses.prefill} 行 Prefill ＋ {uses.decode} 行 Decode
          </span>
          <small>
            {r.scenario.sparse < 100 ? '稀疏筛选前的候选查询行。' : '掩码允许访问的逻辑查询行。'}
            不代表物理读取次数。
            <ArrowRight />
          </small>
        </button>
      )}
      <Pair name="输出 ID">{s.generated.join(' ') || '未生成'}</Pair>
      <Pair name="TTFT">{v.ttft === null ? '—' : ms(v.ttft)}</Pair>
      <Pair name="TPOT">{v.tpot === null ? '—' : ms(v.tpot)}</Pair>
      <Pair name="输入前向量">{r.recomputed} 个位置</Pair>
      <Pair name="后端读 / H2D">
        {bytes(v.loads)} / {bytes(v.h2d)}
      </Pair>
      <Pair name="当前页引用">{s.pages.length}</Pair>
      <Pair name="完成写回">{s.written.length ? s.written.map((b) => 'B' + b).join('、') : '无'}</Pair>
      {s.generated.length === r.scenario.output && j.event.kind === 'release' ? (
        <button className="jump-object" onClick={j.replay}>
          <Rewind /> 用已完成的前缀重放
        </button>
      ) : null}
      <StudyLink j={j} id="kv-30" />
    </div>
  )
}

export function Difference({ j }: { j: Journey }) {
  if (!j.other || !j.b || !j.matching) return null
  const dif = j.dif
  const a = j.a,
    b = j.b
  const evA = j.arm === 'A' ? j.event : a.events[j.matching.id]
  const evB = j.arm === 'B' ? j.event : b.events[j.matching.id]
  const sa = metrics(a),
    sb = metrics(b)
  return (
    <div className="difference">
      <div className="inline-spread">
        <strong>对照运行</strong>
        <small>
          当前 {j.arm}　·　固定输入 {j.trace.input.length}
        </small>
      </div>
      <button onClick={j.diverge} disabled={!dif} className="jump-object">
        {dif ? '首次分歧 · ' + b.events[dif.b].title : '两次执行一致'}
        {dif && <ChevronsRight />}
      </button>
      <div className="compare-rows">
        {[
          ['运行', 'A', 'B'],
          ['此刻', j.absent === 'A' ? '跳过' : evA.title, j.absent === 'B' ? '跳过' : evB.title],
          ['缓存组', a.plan.groups.length, b.plan.groups.length],
          ['块池宽度', bytes(a.plan.poolWidth), bytes(b.plan.poolWidth)],
          ['复用方式', a.plan.connector, b.plan.connector],
          ['有效位置', j.absent === 'A' ? '—' : evA.state.ready, j.absent === 'B' ? '—' : evB.state.ready],
          ['输入计算量', a.recomputed, b.recomputed],
          ['读取', bytes(sa.loads), bytes(sb.loads)],
          ['TTFT', sa.ttft === null ? '—' : ms(sa.ttft), sb.ttft === null ? '—' : ms(sb.ttft)],
        ].map(([k, x, y]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{x}</b>
            <b className={x !== y ? 'delta' : ''}>{y}</b>
          </div>
        ))}
      </div>
      <small>
        {j.notice ||
          (j.matching.skipped
            ? '另一分支跳过这一步，按相邻事件显示。'
            : '当前位置按同类事件对齐。计算量和 TTFT 为全程估算。')}
      </small>
      {j.hasSaved && (
        <button className="jump-object" onClick={() => j.switchArm(j.arm === 'A' ? 'B' : 'A', true)}>
          <Undo2 /> 回到 {j.arm === 'A' ? 'B' : 'A'} 上次停留处
        </button>
      )}
    </div>
  )
}

export function Inspector({ j }: { j: Journey }) {
  const panel = j.panel || 'data'
  const e = j.event
  const quick = comparisonPreset(j.trace.scenario)
  const result = e.kind === 'release' || e.kind === 'finish'
  const options = eventPrompts[e.kind]
  const showRecap = result && j.focus === e.focus
  const outputStage = j.focus === 'engine' && ['first', 'output'].includes(e.kind)
  const deep = j.focus !== e.focus
  const lensTitle = {
    fleet: '设备间任务',
    chip: '计算封装与 HBM',
    board: '执行节点',
    engine: '请求与调度',
    layout: '缓存布局与分组',
    pool: '逻辑块 B' + j.info.block + (j.info.ref ? ' → P' + j.info.ref.id : ''),
    tensor: `L${j.target.layer} · ${j.info.kind.name} 张量`,
    attention: '位置间的依赖',
    forward: '本轮前向',
    logits: '输出投影',
    reduce: '并行归约',
    bits: '位模式与地址',
    transfer: '数据搬运',
  }[j.focus]
  return (
    <div className="request-inspector">
      <div className="inspector-nav">
        {(
          [
            ['data', '数据'],
            ['theory', '原理'],
            ['source', '源码'],
            ['compare', '对照'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} aria-pressed={id === panel} onClick={() => j.inspect(id)}>
            {label}
          </button>
        ))}
        {webGL && (
          <button aria-label="关闭详情" onClick={() => j.inspect('')}>
            <X />
          </button>
        )}
      </div>
      {panel === 'data' && (
        <>
          <div className="inline-spread req-actor">
            <span>{e.actor}</span>
            <code>{e.state.status}</code>
          </div>
          <div className="inline-spread decision-caption">
            <h2>{deep ? lensTitle : question(j)}</h2>
          </div>
          {deep ? (
            <p className="consequence">
              时间已冻结在「{e.title}」。
              <button className="subtle" onClick={j.back}>
                返回现场 <Undo2 />
              </button>
            </p>
          ) : (
            <>
              <p>{e.reason}</p>
              <Status j={j} />
              <p className="consequence">{e.effect}</p>
              <StepDetail j={j} />
            </>
          )}
          {j.notice && !j.other && (
            <small className="inline-notice" role="status">
              {j.notice}
            </small>
          )}
          {j.trace.scenario.strategy === 'Layerwise' && ['layerLoad', 'prefill'].includes(e.kind) && (
            <Pipeline j={j} />
          )}

          <section className="detail-panel">
            {['pool', 'layout', 'transfer'].includes(j.focus) && !showRecap && (
              <Chips
                name="缓存视角"
                options={['pool', 'layout', 'transfer'] as const}
                value={j.focus as 'pool' | 'layout' | 'transfer'}
                title={(v) => ({ pool: '物理块', layout: '布局分组', transfer: '数据搬运' })[v]}
                set={(f) => j.drill(f)}
              />
            )}
            {['bits', 'attention'].includes(j.focus) && (
              <Chips
                name="数值视角"
                options={['bits', 'attention'] as const}
                value={j.focus as 'bits' | 'attention'}
                title={(v) => (v === 'bits' ? '原始字节' : '注意力计算')}
                set={(f) => j.drill(f)}
              />
            )}

            {showRecap ? (
              <Recap j={j} />
            ) : j.focus === 'forward' ? (
              <>
                {e.verification ? (
                  <p>这里用设置中的「可接受草稿数」演示接受前缀，实际推理需要目标模型验证。</p>
                ) : (
                  <ForwardDetail j={j} />
                )}
                <TokenField j={j} />
                <LayerField j={j} />
                <RankField j={j} />
                {!j.info.scalar && (
                  <Jump j={j} focus="tensor">
                    查看专用页布局
                  </Jump>
                )}
              </>
            ) : j.focus === 'logits' || outputStage ? (
              <ReadoutDetail j={j} />
            ) : j.focus === 'pool' || j.focus === 'layout' ? (
              <Mapping j={j} />
            ) : j.focus === 'tensor' || j.focus === 'bits' ? (
              <Geometry j={j} />
            ) : j.focus === 'transfer' ? (
              <TransferPanel j={j} />
            ) : j.focus === 'attention' ? (
              <MathPanel j={j} />
            ) : j.focus === 'engine' ? (
              <EnginePanel j={j} />
            ) : (
              <Network j={j} />
            )}
          </section>
        </>
      )}
      {panel === 'theory' && (
        <div className="linked-topics">
          <div className="inline-spread">
            <h3>这一步的原理</h3>
            <button className="subtle" onClick={() => j.display('knowledge')}>
              全部专题
            </button>
          </div>
          {options.map((id) => (
            <StudyLink key={id} j={j} id={id} />
          ))}
        </div>
      )}
      {panel === 'source' && (
        <section className="event-source">
          <h3>本步源码与时序</h3>
          <Sources ids={eventSources(e.kind, j.trace.scenario)} />
          <small>固定版本中的相关入口，外链需联网。实验耗时由模拟器估算。</small>
          <Pair name="起止时间">
            {ms(e.at)} – {ms(e.end)}
          </Pair>
          {e.work && (
            <Pair name="当前输入区间">
              [{e.work[0]}, {e.work[1]})
            </Pair>
          )}
          {e.dependsOn.map((id) => (
            <button key={id} className="explain-link" onClick={() => j.seek(id)}>
              依赖 · {j.trace.events[id].title}
              <ArrowRight />
            </button>
          ))}
        </section>
      )}
      {panel === 'compare' && (
        <>
          {j.other && <Difference j={j} />}
          <div className="compare-trigger">
            <button className="jump-object" onClick={() => j.display('compare')}>
              <GitCompareArrows /> 配置对照运行
            </button>
            <button className="explain-link" onClick={() => j.compare(quick.patch)}>
              试试{quick.label} <ArrowRight />
            </button>
            {j.trace.scenario.fault !== 'none' && <small>当前条件 · {faults[j.trace.scenario.fault]}</small>}
          </div>
        </>
      )}
    </div>
  )
}
