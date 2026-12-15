import {
  ArrowRight,
  ArrowDown,
  Check,
  Cpu,
  Cylinder,
  HardDrive,
  MemoryStick,
  PencilLine,
  Repeat2,
  Send,
  Server,
} from 'lucide-react'
import { bytes, seq } from '../atlas/address'
import { involvesRank, ms, type RequestTrace } from '../flow/trace'
import { progress as fraction, spanName } from '../flow/access'
import { useClock, useWalkView } from './useWalk'
import { Arithmetic, Variable } from './Arithmetic'
import { homeName, numberText as fmt } from './lesson'
import { Transfer } from './Hardware'
import { headIndex } from '../flow/numerics'
import { excerpts, positionText } from './input'

export function sourceLabel(r: RequestTrace, i: number) {
  const src = r.prefix.sources[i]
  if (src === 'compute') return (i + 1) * r.scenario.block > r.input.length ? '末尾待算' : '需要计算'
  return homeName(src)
}
function Input() {
  const { r, t, pin, j } = useWalkView()
  const anchor = t.token
  const range = excerpts.find((x) => anchor >= x.start - 1 && anchor < x.start - 1 + x.text.length)
  const left = range && positionText(r, anchor) ? range.start - 1 : Math.max(0, anchor - 4)
  const tokens = seq(Math.min(10, r.input.length - left)).map((i) => left + i)
  const words =
    range && tokens.every((k) => positionText(r, k)) ? tokens.map((k) => positionText(r, k)).join('') : ''
  return (
    <div className="dbg-input-story">
      <div className="dbg-flex">
        <Variable name="prompt_text">输入片段</Variable>
        <span>位置 {spanName(left, left + tokens.length)}</span>
      </div>
      <div className="dbg-sentence">
        {left > 0 ? '…' : ''}
        {words || tokens.map((i) => r.input[i]).join('　')}
        {left + tokens.length < r.input.length ? '…' : ''}
      </div>
      <ArrowDown className="dbg-down" />
      <div className="dbg-wordline">
        {tokens.map((i) => (
          <button key={i} aria-pressed={i === anchor} onClick={() => pin({ token: i })}>
            <small>#{i + 1}</small>
            <b>{positionText(r, i) || 'ID'}</b>
            <code>{r.input[i]}</code>
          </button>
        ))}
      </div>
      <p className="dbg-detail">
        {words ? '中文是编号序列的分词示意，实际分词由模型词表决定。' : '这里直接展示已分词的 ID。'}{' '}
        点击上方块可展开所有位置。
      </p>
      <div className="dbg-flex">
        <b>这条请求分成 {r.prefix.sources.length} 块</b>
        <Variable name="request">R17</Variable>
      </div>
      <BlockList preview />
      {j.custom && <small>使用了自定义 ID，分享链接只保留长度。</small>}
    </div>
  )
}
function BlockList({ preview = false }: { preview?: boolean }) {
  const { r, e, t, pin, expand, symbol, j } = useWalkView()
  const { time } = useClock()
  const { state: s } = e
  const size = r.scenario.block,
    chosen = Math.floor(t.token / size)
  const start = Math.max(0, Math.min(chosen - 3, r.prefix.sources.length - 7))
  const work = e.work
  return (
    <div className="dbg-map">
      {r.prefix.sources.slice(start, start + 7).map((src, k) => {
        const b = k + start,
          first = b * size,
          end = Math.min(r.input.length, first + size)
        const ref = s.pages.find((x) => x.group === t.group && x.block === b)
        const blocked = ref && s.invalid.includes(ref.id)
        const copied = e.tasks
          .map((id) => r.tasks[id])
          .some((x) => x.kind === 'h2d' && x.block === b && involvesRank(x, t.rank) && time >= x.end)
        const active = work && work[0] < end && work[1] > first
        const last = Math.min(Math.max(first, s.ready), end)
        const label =
          preview || (e.kind === 'lookup' && s.engine !== 'D')
            ? src === 'HBM'
              ? '直接复用'
              : src === 'DRAM'
                ? '复制到显存'
                : src === 'SSD'
                  ? '读入再复制'
                  : end - first < size
                    ? '计算后续写'
                    : r.scenario.strategy === 'Off'
                      ? '本地计算'
                      : '算满后保存'
            : e.kind === 'release'
              ? '已解除映射'
              : active
                ? '正在计算'
                : blocked
                  ? '无效，须重算'
                  : !ref
                    ? '尚未分配'
                    : last === end
                      ? '已确认'
                      : s.transferring.includes(b)
                        ? copied
                          ? '已复制，待确认'
                          : '待交付'
                        : last > first
                          ? '部分写入'
                          : '只预留空间'
        const Icon =
          src === 'HBM' ? Cpu : src === 'DRAM' ? MemoryStick : src === 'SSD' ? HardDrive : PencilLine
        return (
          <button
            key={b}
            aria-label={'展开 B' + b}
            data-source={src}
            aria-pressed={chosen === b}
            onClick={() => {
              pin({ token: Math.min(end - 1, first + (t.token % size)) })
              expand(true)
            }}
            data-highlight={['block_table', 'new_blocks', 'vllm_block_ids'].includes(symbol) && !!ref}
          >
            <Icon />
            <b>B{b}</b>
            <span>
              {first + 1}–{end}
            </span>
            <span className="dbg-bar">
              <i style={{ width: (100 * (preview ? end - first : last - first)) / size + '%' }} />
              {active && (
                <u
                  style={{
                    left: (100 * Math.max(work[0] - first, 0)) / size + '%',
                    width: (100 * (Math.min(work[1], end) - Math.max(first, work[0]))) / size + '%',
                  }}
                />
              )}
            </span>
            <strong>{ref ? 'P' + ref.id : sourceLabel(r, b)}</strong>
            <ArrowRight />
            <span>{label}</span>
          </button>
        )
      })}
      {!preview && (
        <small>
          选中 B{chosen} · {j.info.state}
          {j.info.ref ? ' · P' + j.info.ref.id + ' 第 ' + (j.info.slot + 1) + ' 格' : ''}
        </small>
      )}
    </div>
  )
}
function Queue() {
  const { r, e, step } = useWalkView()
  const s = e.state
  const rows = [{ id: 17, used: s.scheduled, replica: 0, status: s.status }, ...s.others]
  const display: Record<string, string> = {
    WAITING: '排队',
    Prefill: '处理输入',
    Decode: '继续生成',
    WAITING_FOR_REMOTE_KVS: '等外部缓存',
  }
  return (
    <>
      <div className="dbg-flex">
        <Variable name="token_budget">每个副本的计算预算</Variable>
        <b>{r.scenario.budget} 个位置</b>
      </div>
      {rows.map((row) => (
        <div className="dbg-line-item" key={row.id} data-highlight={e.evicted?.includes(row.id)}>
          <strong>R{row.id}</strong>
          <small>副本 {row.replica}</small>
          <span>{display[row.status] ?? row.status}</span>
          <div className="dbg-meter">
            <i style={{ width: (100 * row.used) / r.scenario.budget + '%' }} />
          </div>
          <b>{row.used}</b>
        </div>
      ))}
      {step.op === 'preempt' && <BlockList />}
    </>
  )
}
function DeviceShards() {
  const { r, t, pin } = useWalkView()
  const { plan: p, scenario: c } = r
  return (
    <div className="dbg-device-grid">
      {seq(p.rankCount).map((rank) => {
        const firstLayer = Math.floor(rank / c.tp) * p.layersPerStage
        const start = headIndex(p, c, rank, 0)
        return (
          <button key={rank} aria-pressed={rank === t.rank} onClick={() => pin({ rank })}>
            <Cpu />卡 {rank}{' '}
            <span>
              L{firstLayer}–{firstLayer + p.layersPerStage - 1}
            </span>
            <small>
              {r.model.compressed
                ? '共享压缩向量的本地副本'
                : '缓存头 ' + start + (p.heads > 1 ? '–' + (start + p.heads - 1) : '')}
            </small>
          </button>
        )
      })}
    </div>
  )
}
function Move() {
  const { r, e, t, step, j } = useWalkView()
  const { time, progress } = useClock()
  const { op, task } = step
  const jobs = e.tasks.map((id) => r.tasks[id])
  const shared = r.scenario.handoff === 'shared'
  const media = jobs.some((x) => x.name === '媒体特征')
  const io =
    task ??
    jobs.find((x) => x.kind === 'write' && x.start <= time && x.end > time) ??
    jobs.find((x) => x.kind === 'send')
  const from =
    op === 'collective'
      ? 'collective'
      : op === 'handoff'
        ? media
          ? 'E'
          : shared
            ? r.scenario.backend
            : 'P'
        : (io?.source ?? 'HBM')
  const to =
    op === 'collective'
      ? 'HBM'
      : op === 'handoff'
        ? media
          ? 'P'
          : shared
            ? 'HBM'
            : 'D'
        : (io?.target ?? 'DRAM')
  const label = (name: string, dest = false) =>
    op === 'collective'
      ? '卡 ' + (dest ? (t.rank + 1) % r.plan.rankCount : t.rank)
      : (({ E: '图像编码端', P: '处理输入端', D: '生成端' } as Record<string, string>)[name] ??
        homeName(name))
  const amount = io ? fraction(io, time) : progress
  const selected = Math.floor(t.token / r.scenario.block)
  const current =
    io?.block ??
    (op === 'handoff' && !media && !e.state.transferring.includes(selected)
      ? e.state.transferring[0]
      : selected)
  return (
    <>
      <div className="dbg-transfer">
        <strong>{label(from)}</strong>
        <div>
          <span>
            {op === 'collective'
              ? '协作计算'
              : op === 'handoff'
                ? media
                  ? '图像特征'
                  : '历史缓存'
                : 'B' + current}{' '}
            · {Math.round(amount * 100)}%
          </span>
          <div className="dbg-meter">
            <i style={{ width: 100 * amount + '%' }} />
          </div>
        </div>
        <strong>{label(to, true)}</strong>
      </div>
      <Transfer from={from} to={to} amount={amount} />
      {op === 'collective' && (
        <>
          <DeviceShards />
          <small>连线示意所选卡与相邻卡的通信。下表按本轮所有层合计。</small>
        </>
      )}
      {op === 'handoff' && !media && (
        <div className="dbg-flex">
          <b>B{current}</b>
          {shared ? (
            <span>共享存储中的完整块</span>
          ) : (
            <span>
              输入端 · P
              {e.state.senderPages.find((ref) => ref.block === current && ref.group === t.group)?.id ?? '—'}
            </span>
          )}
          <ArrowRight />
          <span>
            生成端 · P{e.state.pages.find((ref) => ref.block === current && ref.group === t.group)?.id ?? '—'}
          </span>
        </div>
      )}
      {op === 'collective' ? (
        jobs
          .filter((x) => x.collective)
          .map((x) => (
            <div className="dbg-line-item" key={x.id}>
              <b>{x.collective}</b>
              <span>
                {x.collective === 'EP'
                  ? '分发给专家'
                  : x.collective === 'PP'
                    ? '交给下一组层'
                    : '合并局部输出'}
              </span>
              <code>{bytes(x.bytes!)}</code>
            </div>
          ))
      ) : op === 'handoff' ? (
        <p className="dbg-detail">
          {media
            ? '媒体特征送到输入端，不是历史缓存。'
            : shared
              ? '从共享存储读取已发布的整块，尾部由生成端重算。'
              : '两端分别管理自己的页号，旧页仍可能在写回。'}{' '}
          {e.reason}
        </p>
      ) : (
        <>
          <div className="dbg-flex">
            <b>{op === 'save' || op === 'drain' ? '后台写回' : '本次交付'}</b>
            <span>已确认 {e.state.ready} 个位置</span>
          </div>
          <BlockList />
        </>
      )}
      {op === 'save' && (
        <p className="dbg-detail">开始保存后，计算仍可继续。底部时间轴上方会显示未完成的写回任务。</p>
      )}
      {op === 'collective' && (
        <button className="dbg-inline" onClick={() => j.drill('fleet')}>
          查看各卡分工 <ArrowRight />
        </button>
      )}
    </>
  )
}

function LayerTiming() {
  const { r, t, e, step } = useWalkView()
  const { time } = useClock()
  const layer = step.op === 'layerLoad' ? 0 : t.layer
  const tasks = e.tasks
    .map((id) => r.tasks[id])
    .filter(
      (x) =>
        x.layer !== undefined && Math.abs(x.layer - layer) <= 1 && involvesRank(x, t.rank) && x.end > x.start,
    )
  const left = Math.min(...tasks.map((x) => x.start)),
    right = Math.max(...tasks.map((x) => x.end))
  return (
    <div className="dbg-layer-time">
      <Variable name="current_layer_id">L{layer} 的计算依赖</Variable>
      {tasks.slice(0, 20).map((x) => (
        <div className="dbg-lane" key={x.id}>
          <span>
            L{x.layer} ·{' '}
            {x.kind === 'compute'
              ? '计算'
              : x.kind === 'wait'
                ? '等待'
                : (x.kind === 'read' ? '读取' : '复制') + ' B' + x.block}
          </span>
          <div>
            <i
              data-kind={x.kind}
              style={{
                left: ((x.start - left) * 100) / (right - left) + '%',
                width: ((x.end - x.start) * 100) / (right - left) + '%',
              }}
            />
          </div>
          <code>{ms(x.start)}</code>
        </div>
      ))}
      <p className="dbg-detail">
        当前 {ms(time)} · 每行标出任务的开始时刻。只有当前层所需的数据全部到齐，才会开始这一层的计算。
      </p>
    </div>
  )
}
function Candidates() {
  const { r, e, step, go } = useWalkView()
  const read = r.readouts[0]
  const best = read.candidates[0]
  return (
    <div>
      <div className="dbg-flex">
        <Variable name="sampled_token_ids">候选编号</Variable>
        <span>得分 → 概率</span>
      </div>
      <div className="dbg-candidates">
        {read.candidates.map((x) => (
          <button
            key={x.id}
            aria-pressed={x.id === best.id}
            onClick={() => go(e, 'sample', undefined, {}, undefined, x.id - 300)}
          >
            <code>{x.id}</code>
            <span>{fmt(x.value, 3)}</span>
            <div className="dbg-meter">
              <i style={{ width: (100 * x.probability) / best.probability + '%' }} />
            </div>
            <strong>{fmt(x.probability * 100, 2)}%</strong>
          </button>
        ))}
      </div>
      {step.op === 'choose' && (
        <p className="dbg-detail">概率 = exp(候选分数 − 最高分) ÷ 所有候选的指数和。最高分的分子为 1。</p>
      )}
    </div>
  )
}
function Results() {
  const { r, e, j, go, step } = useWalkView()
  const out = e.state.generated
  const last = out.length === r.scenario.output
  return (
    <>
      <div className="dbg-flex">
        <Variable name="new_token_ids">输出序列</Variable>
        <small>词元编号</small>
      </div>
      <div className="dbg-chips">
        {out.map((id, i) => (
          <button
            key={i}
            title={'查看第 ' + (i + 1) + ' 个结果'}
            onClick={() => go(r.events.find((x) => x.state.generated.length > i)!)}
          >
            <small>第 {i + 1} 个</small>
            <b>{id}</b>
          </button>
        ))}
      </div>
      <div className="dbg-branches">
        <div>
          <Send />
          <span>客户端</span>
          <b>{out.length ? '已接收 ' + out.length + ' 个结果' : '请求未完成'}</b>
        </div>
        <div>
          <Repeat2 />
          <span>下一轮输入</span>
          <b>
            {!out.length
              ? '无'
              : last
                ? '到达上限，不再回填'
                : 'ID ' + out.at(-1) + ' → #' + (r.input.length + out.length)}
          </b>
        </div>
      </div>
      {out.length > 0 && (
        <div className="dbg-output-table">
          {out.map((id, i) => {
            const position = r.input.length + i
            const work = r.events.find((x) => x.work && x.work[0] <= position && x.work[1] > position)
            const done = work && work.id < e.id
            return (
              <button key={i} disabled={!work} onClick={() => work && go(work, 'slot', position)}>
                <code>ID {id}</code>
                <ArrowRight />
                <span>{work ? '位置 #' + (position + 1) : '最后一个结果'}</span>
                <b>{done ? '已写入缓存' : work ? '等待下一轮' : '不产生新缓存'}</b>
              </button>
            )
          })}
        </div>
      )}
      {step.op === 'release' && (
        <>
          <div className="dbg-flex">
            <b>本次计算 {r.recomputed} 个输入位置</b>
            <span>归还 {e.returned?.length} 页</span>
          </div>
          {last && (
            <button className="dbg-inline" onClick={j.replay}>
              用已完成的前缀重放 <ArrowRight />
            </button>
          )}
        </>
      )}
    </>
  )
}
export function System() {
  const { e, r, step, t, j, go } = useWalkView()
  const s = e.state
  switch (step.op) {
    case 'entry':
      return <Input />
    case 'queue':
    case 'preempt':
      return <Queue />
    case 'h2d':
    case 'read':
    case 'save':
    case 'drain':
    case 'collective':
    case 'handoff':
      return <Move />
    case 'layerLoad':
    case 'overlap':
      return <LayerTiming />
    case 'sample':
      return <Arithmetic />
    case 'choose':
      return <Candidates />
    case 'first':
    case 'output':
    case 'finish':
    case 'release':
      return <Results />
    case 'encode':
      return (
        <div className="dbg-branches">
          <div>
            <Server />
            媒体输入<b>一张图片</b>
          </div>
          <div>
            <Cpu />
            编码器<b>64 个特征位置</b>
          </div>
        </div>
      )
    case 'draft':
      return (
        <div className="dbg-chips">
          {seq(e.verification!.proposed).map((i) => (
            <div key={i}>
              <span>草稿 {i + 1}</span>
              <b>
                {i < e.verification!.accepted ? '接受' : i === e.verification!.accepted ? '纠正' : '丢弃'}
              </b>
            </div>
          ))}
          <div>
            <small>本轮确认</small>
            <b>{e.verification!.accepted + 1} 个结果</b>
          </div>
        </div>
      )
    case 'reject':
      return <div className="dbg-formula">{e.effect}</div>
    default:
      return (
        <>
          <div className="dbg-flex">
            <Variable name={step.op === 'lookup' ? 'num_new_computed_tokens' : 'block_table'}>
              输入块与显存页
            </Variable>
            <span>
              显存中已确认 {s.ready} / {r.input.length}
            </span>
          </div>
          <BlockList />
          <div className="dbg-branches">
            <div>
              <Cylinder />
              <span>当前观察</span>
              <b>
                #{t.token + 1} · B{j.info.block} · 偏移 {j.info.slot}
              </b>
            </div>
            <div>
              <Check />
              <span>{j.info.source}</span>
              <b>{j.info.usable ? '可以读取' : j.info.state}</b>
            </div>
          </div>
          {r.scenario.preset === 5 && (
            <p className="dbg-detail">
              查看同一位置在两种结构中的可见性。
              {j.info.group.kind === 'SWA' ? '窗口长度 ' + j.info.group.window : '全注意力'}，#{t.query + 1}{' '}
              {j.info.visible ? '可见' : '不可见'} #{t.token + 1}。通过顶部 A / B 切换。
            </p>
          )}
          {e.work && (
            <>
              <div className="dbg-flex">
                <b>本轮写入范围</b>
                <span>{spanName(...e.work)}</span>
              </div>
              <div className="dbg-inline-list">
                {j.writes.map((w) => (
                  <button
                    key={w.ref.id}
                    onClick={() => {
                      go(e, 'slot', w.ref.block * r.scenario.block + w.from, {
                        token: w.ref.block * r.scenario.block + w.from,
                      })
                    }}
                  >
                    P{w.ref.id} 第 {w.from + 1}–{w.to} 格
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )
  }
}
