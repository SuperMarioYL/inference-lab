import { Narration, usePlayback } from './Playback'
import type { ReactNode } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowLeftRight,
  Check,
  Cpu,
  Database,
  FileText,
  HardDrive,
  MemoryStick,
  MessageCircleQuestion,
  ScanText,
  Send,
  type LucideIcon,
} from 'lucide-react'
import { positionText } from '../debug/input'
import { numberText } from '../debug/lesson'
import { spanName } from '../flow/access'
import type { RequestTrace } from '../flow/trace'
import type { Journey } from '../flow/useJourney'
import { chapters, words, type RepeatRuns, type TransferPhase } from './story'

type Note = [LucideIcon, string, ReactNode]

function Page({
  title,
  intro,
  children,
  notes,
}: {
  title: string
  intro: ReactNode
  children: ReactNode
  notes: Note[]
}) {
  return (
    <article className="guide-page">
      <div aria-live="polite" aria-atomic="true">
        <h1>{title}</h1>
        <p className="guide-lead">{intro}</p>
      </div>
      <div className="guide-layout">
        <div className="guide-figure">{children}</div>
        <Narration />
        <ol className="guide-notes">
          {notes.map(([Icon, heading, body]) => (
            <li key={heading}>
              <i>
                <Icon />
              </i>
              <div>
                <h2>{heading}</h2>
                <p>{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </article>
  )
}

function Words({ j }: { j: Journey }) {
  return (
    <div className="guide-words" role="group" aria-label="选择要跟踪的词元">
      {words.map((token) => (
        <button
          key={token}
          aria-pressed={token === j.target.token}
          onClick={() => j.guideTo({ ...j.guide!, token })}
        >
          <b>{positionText(j.trace, token)}</b>
          <small>#{token + 1}</small>
        </button>
      ))}
    </div>
  )
}

function Passage({ j }: { j: Journey }) {
  return (
    <>
      <div className="guide-passage">
        <div>
          <FileText />
          航海记录节选
        </div>
        <p>
          …傍晚，
          {words.map((token) =>
            token === j.target.token ? (
              <mark key={token}>{positionText(j.trace, token)}</mark>
            ) : (
              positionText(j.trace, token)
            ),
          )}
          。…
        </p>
        <div>
          <MessageCircleQuestion />
          你的问题
        </div>
        <p>根据记录，第一艘渔船何时返回港口？</p>
      </div>
      <div className="guide-down">
        <ArrowDown />
        把记录中的这几个字拆开看
      </div>
      <Words j={j} />
      <p className="guide-caption">点词可以换位置。中文仅作分词示意。</p>
    </>
  )
}

// Rows and formula terms are alternative entry points into the same
// narration. In the text-only fallback there is no animation to seek.
function LinkedRow({
  children,
  row,
  term,
  className,
  status,
}: {
  children: ReactNode
  row?: number
  term?: number
  className?: string
  status?: string
}) {
  const flow = usePlayback()
  const index = term ?? flow?.steps.findIndex((step) => step.row === row) ?? -1
  if (!flow || index < 0)
    return (
      <div className={className} data-status={status}>
        {children}
      </div>
    )
  const selected = term === undefined ? flow.beat.row === row : term === flow.index
  return (
    <button
      type="button"
      className={className}
      data-status={status}
      data-linked={selected}
      aria-pressed={selected}
      title={'单独演示 · ' + flow.steps[index].name}
      onClick={() => flow.seek(index)}
    >
      {children}
    </button>
  )
}

function Cache({ j, transfer }: { j: Journey; transfer?: TransferPhase }) {
  const { trace: r, event: e, target: t } = j
  const received = transfer === 'ready'
  const ready = received ? e.state.ready : r.prefix.local
  const moving = typeof transfer === 'object' ? transfer : undefined
  const sources = {
    HBM: [Cpu, '显存', '直接用'],
    DRAM: [MemoryStick, '主机内存', '等复制'],
    SSD: [HardDrive, '硬盘', '等读入'],
    compute: [ScanText, '没有缓存', '需要计算'],
  } as const
  const from = r.prefix.sources.indexOf('compute')
  return (
    <div className="guide-cache">
      <div className="guide-cache-row">
        <span>输入位置</span>
        <span>{transfer ? '数据怎么走' : '缓存来源'}</span>
        <span>当前状态</span>
      </div>
      {r.prefix.sources.slice(0, from + 1).map((src, i) => {
        const start = i * r.scenario.block
        const fresh = src === 'compute'
        const end = fresh ? r.input.length : start + r.scenario.block
        const [Icon, label, pending] = sources[src]
        const usable = end <= ready
        const active = moving?.block === i
        const copied = moving?.block !== undefined && moving.block > i
        return (
          <LinkedRow
            key={i}
            row={i}
            className="guide-cache-row"
            status={usable ? 'ready' : fresh ? 'new' : active ? 'active' : 'waiting'}
          >
            <b>{spanName(start, end)}</b>
            <span>
              <Icon />
              {label}
              {transfer && src === 'SSD' && (
                <>
                  <ArrowRight />
                  主机内存
                </>
              )}
              {transfer && (src === 'SSD' || src === 'DRAM') && (
                <>
                  <ArrowRight />
                  显存
                </>
              )}
            </span>
            <strong>
              {usable ? (
                <>
                  <Check />
                  {src === 'HBM' ? '直接用' : '已确认'}
                </>
              ) : active ? (
                moving.kind === 'read' ? (
                  '读入中'
                ) : (
                  '复制中'
                )
              ) : copied ? (
                '待确认'
              ) : (
                pending
              )}
            </strong>
          </LinkedRow>
        )
      })}
      <div className="guide-meter">
        <i style={{ width: (ready / r.input.length) * 100 + '%' }} />
        <b style={{ left: ((t.token + 0.5) / r.input.length) * 100 + '%' }}>
          {positionText(r, t.token)} #{t.token + 1}
        </b>
      </div>
      <p>
        {received ? '取回后能复用' : '现在能复用'} <strong>{ready}</strong> / {r.input.length} 个位置
      </p>
    </div>
  )
}

function Store({ j }: { j: Journey }) {
  const flow = usePlayback()
  const { target: t, info, trace: r } = j
  const part = r.model.projections(t.token, t.layer, info.globalHead).cache.value[t.dim]
  return (
    <>
      <Words j={j} />
      <div className="guide-down">
        <ArrowDown />
        为每个位置算出一份 K 和 V
      </div>
      <div className="guide-slots" data-writing={flow?.index === 2 || flow?.index === 3}>
        <div>
          <Cpu />
          显存页 P{info.ref!.id} <small>第 {info.slot + 1} 格</small>
        </div>
        <div className="guide-cells">
          {words.map((token) => (
            <span key={token} data-active={token === t.token}>
              {(token % r.scenario.block) + 1}
            </span>
          ))}
        </div>
        <div className="guide-value">
          「{positionText(r, t.token)}」的 V 第 {t.dim + 1} 项{' '}
          <b>{flow?.index === 0 ? '已预留，待计算' : numberText(part, 8)}</b>
        </div>
      </div>
      <p className="guide-caption">
        这里只放大了这一页的第 {(words[0] % r.scenario.block) + 1}–{(words.at(-1)! % r.scenario.block) + 1}{' '}
        格。换个词，格子和数值会一起变。
      </p>
    </>
  )
}

function Read({ j }: { j: Journey }) {
  const { target: t, info, trace: r } = j
  const row = j.attention!
  return (
    <>
      <div className="guide-query">
        第一艘渔船何时返回港口<mark>？</mark>
      </div>
      <div className="guide-down">
        <ArrowDown />第 {t.query + 1} 个位置回看前文
      </div>
      <Words j={j} />
      <div className="guide-math">
        <LinkedRow term={1}>
          第 {info.slot + 1} 格的值<b>{numberText(row.values[t.token], 8)}</b>
        </LinkedRow>
        <i>×</i>
        <LinkedRow term={2}>
          分到的权重<b>{(row.weight * 100).toFixed(4)}%</b>
        </LinkedRow>
        <i>≈</i>
        <LinkedRow term={3}>
          这个词的贡献<b>{row.contributions[t.token].toFixed(7)}</b>
        </LinkedRow>
      </div>
      <p className="guide-caption">
        点不同的词，对比它们各自的贡献。{r.input.length} 个位置合起来约为 {row.result.toFixed(6)}。
      </p>
    </>
  )
}

function Candidates({ r }: { r: RequestTrace }) {
  const flow = usePlayback()
  const { candidates, id } = r.readouts[0]
  return (
    <div className="guide-candidates">
      <h2>
        候选词元的概率 <small>只看前 3 名</small>
      </h2>
      {candidates.slice(0, 3).map((c) => (
        <div key={c.id} data-active={c.id === id} data-linked={flow?.beat.row === 0 && c.id === id}>
          <span>ID {c.id}</span>
          <i>
            <b style={{ width: c.probability * 100 + '%' }} />
          </i>
          <strong>{(c.probability * 100).toFixed(2)}%</strong>
        </div>
      ))}
      <p>
        {flow && flow.index !== 2 ? (
          '先给每个候选打分，再看谁的概率最高。'
        ) : (
          <>
            <Check />
            选择概率最高的 <b>ID {id}</b>
          </>
        )}
      </p>
    </div>
  )
}

function Outputs({ r }: { r: RequestTrace }) {
  return (
    <div className="guide-outputs">
      <div>
        <span>轮次</span>
        <span>读到哪里</span>
        <span />
        <span>新输出</span>
      </div>
      {r.readouts.map(({ id, coords }, i) => (
        <LinkedRow key={i} row={i}>
          <span>第 {i + 1} 轮</span>
          <span>
            #{coords.query + 1}　{!i ? '「？」' : 'ID ' + r.tokens[coords.query]}
          </span>
          <ArrowRight />
          <b>ID {id}</b>
        </LinkedRow>
      ))}
      <p className="guide-caption">从第二行开始，每行的输入都是上一行的输出。</p>
    </div>
  )
}

function Replay({ j, runs }: { j: Journey; runs: RepeatRuns }) {
  const { trace: r, target: t } = j
  const { edited } = j.guide!
  const word = positionText(r, t.token)
  const { cold, warm, changed } = runs
  const saved = r.input.length - warm.recomputed
  const same = r.input.length - changed.recomputed
  const comparisons: [string, RequestTrace][] = edited
    ? [
        ['刚才这次', r],
        ['原样再问', warm],
        ['只改一处', changed],
      ]
    : [
        ['完全没缓存', cold],
        ['刚才这次', r],
        ['原样再问', warm],
      ]
  const notes: Note[] = edited
    ? [
        [ScanText, '只改了一个位置', `第 ${t.token + 1} 个位置变了，前 ${same} 个位置仍然完整匹配。`],
        [
          Database,
          '为什么连前面几个也要算？',
          `这里按整块复用。第 ${same + 1}–${saved} 个位置同属一块，改动落在这块里，整块就要重算。`,
        ],
        [
          Cpu,
          '后面的计算也依赖前文',
          `末尾 ${warm.recomputed} 个位置也要算。合起来比原样再问多算了 ${changed.recomputed - warm.recomputed} 个。`,
        ],
      ]
    : [
        [
          Database,
          '多存下了一整块',
          `第 ${r.prefix.cut + 1}–${saved} 个位置算完后，凑满了 ${r.scenario.block} 个，可以一起保存。`,
        ],
        [Cpu, '显存可以交还', '等写回完成，这条请求就归还了显存页。下次能否复用，要看缓存还在不在。'],
        [
          ScanText,
          '末尾还得算',
          `最后 ${warm.recomputed} 个位置没凑满一块。这个例子只复用完整块，所以它们要重新计算。`,
        ],
      ]
  return (
    <Page
      title={
        edited
          ? `只改「${word}」，要算 ${changed.recomputed} 个位置？`
          : `再问一次，为什么只算 ${warm.recomputed} 个位置？`
      }
      intro={
        edited
          ? `只换掉第 ${t.token + 1} 个词元，其他输入和缓存条件保持不变。`
          : `假设输入完全一样，保存好的整块缓存都还在。这次连「${word}」也能直接复用。`
      }
      notes={notes}
    >
      <div className="guide-replay">
        <h2>对比 {r.input.length} 个位置的输入计算量</h2>
        {comparisons.map(([label, run], i) => (
          <LinkedRow key={label} row={i} className="comparison-row">
            <p>
              <b>{label}</b>
              <span>复用 {r.input.length - run.recomputed}</span>
              <strong>新算 {run.recomputed}</strong>
            </p>
            <div className="guide-meter">
              <i style={{ width: (1 - run.recomputed / r.input.length) * 100 + '%' }} />
            </div>
          </LinkedRow>
        ))}
        <button className="guide-edit" onClick={() => j.guideTo({ ...j.guide!, edited: !edited })}>
          <ArrowLeftRight />
          {edited ? '恢复原文再比较' : `试试只改「${word}」`}
        </button>
      </div>
    </Page>
  )
}

export function Scene({ j, runs, transfer }: { j: Journey; runs?: RepeatRuns; transfer: TransferPhase }) {
  const { trace: r, event: e, target: t, info } = j
  const word = positionText(r, t.token)
  const n = r.input.length
  const position = t.token + 1
  const first = r.readouts[0]
  switch (chapters[j.guide!.chapter].op) {
    case 'entry':
      return (
        <Page
          title={`读到问号时，模型怎么用上前面的「${word}」？`}
          intro="假设你发给模型一份航海记录，想让它根据前文回答问题。我们跟着其中一个词走一遍。"
          notes={[
            [
              FileText,
              '人能从前文读出答案',
              '我们一看就知道答案是“傍晚”。模型则要根据前文，一个片段一个片段地生成结果。',
            ],
            [
              ScanText,
              '模型读的是小片段',
              `这些片段叫词元。整份记录加上问题共 ${n} 个词元，「${word}」在第 ${position} 个位置。`,
            ],
            [Database, '先看能不能少算一点', '开头和上次一样的那部分，可能还存着算好的数据。'],
          ]}
        >
          <Passage j={j} />
        </Page>
      )
    case 'lookup':
      return (
        <Page
          title="哪些地方已经算过了？"
          intro={`上次算好的中间结果叫缓存。这里每 ${r.scenario.block} 个位置存成一块，系统从头逐块查找。`}
          notes={[
            [
              Cpu,
              '就在计算卡上',
              `显存是计算卡上的内存。前 ${e.state.ready} 个位置的缓存就在这里，能直接用。`,
            ],
            [
              HardDrive,
              '找到了，还得搬',
              `另有 ${r.prefix.credit} 个位置的缓存分散在主机内存和硬盘。UCM 负责把它们送回显存。`,
            ],
            [
              ScanText,
              `「${word}」在哪一段？`,
              `第 ${position} 个位置落在最后一行。这里没有缓存，需要重新算。`,
            ],
          ]}
        >
          <Cache j={j} />
        </Page>
      )
    case 'resume':
      return (
        <Page
          title={transfer === 'ready' ? `这次只要新算 ${r.recomputed} 个位置` : '先把两块缓存送回显存'}
          intro={`UCM 把两块缓存送进显存。等负责安排计算的 vLLM 调度器确认后，模型就能跳过前 ${e.state.ready} 个位置。`}
          notes={[
            [
              MemoryStick,
              '两条路，送到同一个地方',
              '主机内存里的数据直接复制到显存。硬盘上的数据先读进主机内存，再复制到显存。',
            ],
            [
              Database,
              '把能用的连起来',
              `原有 ${r.prefix.local} 个，取回 ${r.prefix.credit} 个。现在第 1 到第 ${e.state.ready} 个位置都能复用。`,
            ],
            [
              Cpu,
              `${n} − ${e.state.ready} = ${r.recomputed}`,
              `剩下的分三批，分别算 ${r.events
                .filter((x) => x.kind === 'prefill')
                .map((x) => x.work![1] - x.work![0])
                .join('、')} 个。「${word}」就在第一批。`,
            ],
          ]}
        >
          <Cache j={j} transfer={transfer} />
        </Page>
      )
    case 'store':
      return (
        <Page
          title={`「${word}」算完，显存里存了什么？`}
          intro={`第一批处理第 ${spanName(...e.work!)} 个位置。键 K 用来比较相关程度，值 V 保存内容。`}
          notes={[
            [ScanText, '用 K 判断相关程度', '读到问题时，模型会用每个位置的 K 来判断这个位置有多相关。'],
            [
              Database,
              'V 提供要用的内容',
              '每一层都有自己的 K 和 V。我们挑出 V 里的一个数，看后面怎么用它。',
            ],
            [
              Cpu,
              `存到显存页 P${info.ref!.id}，第 ${info.slot + 1} 格`,
              `显存按页分格。这一页从输入的第 ${info.block * r.scenario.block + 1} 个位置开始，所以第 ${position} 个对应第 ${info.slot + 1} 格。`,
            ],
          ]}
        >
          <Store j={j} />
        </Page>
      )
    case 'sum':
      return (
        <Page
          title={`读到「？」时，又用上了「${word}」`}
          intro={`模型算完前两批，读到了最后一个位置。它把前文的信息汇在一起，每个词占的比重可以不同。`}
          notes={[
            [
              ScanText,
              '先分配权重',
              '模型用问号所在位置的查询（Q）和各个位置的 K 做比较，相关程度越高，分到的权重越大。',
            ],
            [
              MemoryStick,
              `再读显存页 P${info.ref!.id}，第 ${info.slot + 1} 格`,
              `从显存里取出「${word}」的 V。把刚才那个数乘上分到的权重，就得到它这一项的贡献。`,
            ],
            [Cpu, '最后把贡献相加', '这就是注意力计算的一部分。切换选中的词只改变观察位置，整行的和不变。'],
          ]}
        >
          <Read j={j} />
        </Page>
      )
    case 'choose':
      return (
        <Page
          title="模型怎么选出第一个结果？"
          intro={`「${word}」的贡献已计入刚才的总和 ${first.headValue.toFixed(6)}。模型把它和其他计算结果合在一起，再给候选词元打分。`}
          notes={[
            [
              Cpu,
              '把分数换成概率',
              `教学模型的词表里有 ${first.candidates.length} 个候选。分数越高，对应的概率越大。`,
            ],
            [
              Send,
              `第一个输出是 ID ${first.id}`,
              '这个例子总选概率最高的候选。ID 是词表里的编号，和它在句子里的位置是两回事。',
            ],
            [
              MessageCircleQuestion,
              '为什么没有直接回答“傍晚”？',
              '中文只用来讲解位置。这里用固定编号和教学权重演示计算，不具备真实问答能力。',
            ],
          ]}
        >
          <Candidates r={r} />
        </Page>
      )
    case 'output':
      return (
        <Page
          title="刚生成的结果，成了下一轮的输入"
          intro={`第一个输出 ID ${first.id} 接到原文后面，占第 ${n + 1} 个位置。模型据此再选一个，直到返回 ${r.scenario.output} 个结果。`}
          notes={[
            [Database, '前文的缓存继续用', `「${word}」的 K 和 V 仍在显存中。新位置可以继续读它们。`],
            [
              Cpu,
              '每次只追加一个位置',
              `后面 ${r.readouts.length - 1} 轮依次处理第 ${n + 1} 到第 ${e.state.processed} 个位置。`,
            ],
            [
              Send,
              `到 ID ${r.readouts.at(-1)!.id} 就停`,
              '已达到设定的输出数量，最后一个结果不用再送回模型。',
            ],
          ]}
        >
          <Outputs r={r} />
        </Page>
      )
    case 'release':
      return <Replay j={j} runs={runs!} />
  }
}
