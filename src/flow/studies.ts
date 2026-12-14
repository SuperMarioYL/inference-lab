import { catalog, chapters } from '../lessons'
import { caseStudies, sections, topics, topicRoute, sources, matchesQuery } from '../atlas/catalog'
import { configure, preset, numbered, type Scenario } from './scenario'
import type { Focus, Kind, RequestTrace } from './trace'

export interface Study {
  id: string
  name: string
  intro: string
  section: string
  focus: Focus
  kinds: Kind[]
  search: string
  category: '推理原理' | '数据专题' | '工程案例'
}
const placement = new Map<string, { focus: Focus; kinds: Kind[] }>()
function place(focus: Focus, kinds: Kind[], ids: string) {
  for (const id of ids.split(' ')) placement.set(/^\d+$/.test(id) ? topicRoute(+id) : id, { focus, kinds })
}
place('engine', ['entry', 'encode'], 'tokenizer logic engine follow')
place('engine', ['queue', 'preempt', 'resume'], 'queue scheduler chunk budget async preempt')
place('board', ['boot', 'entry', 'allocate'], 'worker')
place('chip', ['boot', 'allocate'], 'chip')
place('layout', ['boot', 'allocate', 'lookup'], 'mha mqa gqa mla dsa hybrid 1 2 3 4 5 6 7 8 9')
place('pool', ['allocate', 'release', 'preempt'], 'hbm blockTable slot fragment share lru evict')
place('pool', ['lookup', 'resume'], 'apc hash lookup rank hla fawa 10 16 28 boundary')
place(
  'transfer',
  ['dispatch', 'wait', 'receive', 'layerLoad'],
  'connector meta direct layerwise transfer store pipeline dram ssd 3fs moon prefetch compress 14 18 19 21 22 23 24 25 29 critical',
)
place('transfer', ['save', 'drain', 'finish'], 'save 26')
place('transfer', ['receive', 'resume', 'reject'], 'failure rollback 27')
place('tensor', ['allocate', 'prefill', 'decode'], '11 12 13 15')
place('bits', ['wait', 'save', 'receive', 'prefill'], '17 20')
place('tensor', ['prefill', 'decode'], 'embed model ffn residual norm prefill fusion cuda acl quant lora')
place(
  'attention',
  ['prefill', 'decode'],
  'attention rope mask softmax swa flash online esa gsa kvstar blend recompute',
)
place('attention', ['draft', 'decode', 'output'], 'decode spec mtp eagle')
place('attention', ['sample', 'first', 'output'], 'sampling logits')
place('fleet', ['collective', 'boot', 'prefill'], 'tp pp dp ep pcp dcp moe collective')
place('fleet', ['handoff', 'encode'], 'pd epd ec')
place('engine', ['first', 'output', 'finish', 'release'], 'ttft tpot itl throughput goodput hit roof 30')

function study(
  id: string,
  name: string,
  intro: string,
  section: string,
  category: Study['category'],
  terms: string,
): Study {
  const where = placement.get(id)
  if (!where) throw Error('Missing request context for ' + id)
  return {
    id,
    name,
    intro,
    section,
    category,
    ...where,
    search: [id, name, intro, section, terms].join(' '),
  }
}
export const studies = [
  ...topics.map((t) =>
    study(
      topicRoute(t.id),
      t.name,
      t.experiment,
      sections[t.chapter].title,
      '数据专题',
      t.check + ' ' + t.refs.map((id) => sources[id].join(' ')).join(' '),
    ),
  ),
  ...catalog.map((t) => study(t.id, t.name, t.intro, chapters[t.chapter - 1], '推理原理', t.src)),
  ...caseStudies.map((t) => study(t.id, t.title, t.name, '工程案例', '工程案例', t.id)),
]
export const studyById = (id: string) => studies.find((s) => s.id === id)
export const findStudies = (query: string) => studies.filter((s) => matchesQuery(query, s.search))

export function studyStep(trace: RequestTrace, item: Study) {
  const { events } = trace
  if (item.id === 'pd' || item.id === 'epd') {
    const transfer = events.find((e) => e.kind === 'handoff' && e.state.engine === 'D')
    if (transfer) return transfer
  }
  if (item.id === 'layerwise' || item.id === 'critical')
    return (
      events.find((e) => e.kind === 'layerLoad') ?? events.find((e) => e.kind === 'prefill') ?? events[0]
    )
  if (item.id === 'preempt') return events.find((e) => e.kind === 'preempt') ?? events[2]
  if (item.id === 'kv-06')
    return (
      events.find((e) => e.kind === 'allocate' && e.state.pages.some((p) => p.block === 1)) ?? events[0]
    )
  if (item.id === 'slot' || item.id === 'kv-13')
    return events.find((e) => e.kind === 'wait') ?? events.find((e) => e.kind === 'prefill') ?? events[0]
  if (item.id === 'kv-30' || item.id === 'tpot' || item.id === 'itl') return events.at(-1)!
  for (const kind of item.kinds) {
    const event = events.find((e) => e.kind === kind)
    if (event) return event
  }
  return events[0]
}

// Legacy links enter a compatible event with the original coordinate range.
// They never create a second renderer or a second clock.
export function scenarioForStudy(id: string) {
  const is = (keys: string) => keys.split(' ').includes(id)
  if (is('preempt queue scheduler chunk budget async')) return preset(4)
  if (is('pd epd ec spec mtp eagle')) return preset(id === 'pd' ? 7 : 10)
  if (is('swa hybrid kv-06 kv-07 kv-08')) return configure(preset(5), { model: 'mixed' })
  if (is('tp dp ep collective moe dcp pcp')) return preset(6)
  if (id === 'pp') return configure(preset(3), { deployment: 'cluster', pp: 2 })
  if (id === 'kv-17') return configure(preset(3), { tp: 1, deployment: 'single', poolMiB: 128 })
  if (is('layerwise critical kv-25')) return preset(8)
  if (is('failure rollback kv-27')) return preset(9)
  if (is('hla kv-05 kv-10'))
    return configure(preset(3), {
      model: 'glm',
      platform: 'npu',
      tp: 8,
      input: numbered(3074),
      local: 0,
      host: 2,
      disk: 2,
      poolMiB: 512,
    })
  if (is('kv-04 fawa')) return configure(preset(3), { model: 'v4' })
  if (is('kv-02 mla')) return configure(preset(3), { model: 'mla' })
  if (is('kv-03 kv-19 dsa esa gsa kvstar')) return configure(preset(3), { model: 'dsa', sparse: 50 })
  if (is('3fs moon')) return configure(preset(3), { backend: id === 'moon' ? 'Mooncake' : '3FS' })
  if (is('home map slot hbm blockTable hash lookup rank follow apc fragment share'))
    return configure(preset(3), {
      input: numbered(18),
      block: 4,
      tp: 1,
      deployment: 'single',
      chunk: 6,
      budget: 8,
      output: 4,
    })
  return configure(preset(3), { tp: 1, deployment: 'single' })
}

export const eventPrompts: Record<Kind, string[]> = {
  boot: ['kv-06', 'chip', 'kv-05', 'kv-08', 'tp'],
  entry: ['tokenizer', 'engine', 'logic', 'queue'],
  encode: ['ec', 'epd', 'attention'],
  queue: ['scheduler', 'budget', 'chunk', 'preempt', 'async'],
  lookup: ['hash', 'apc', 'kv-16', 'kv-10', 'boundary'],
  allocate: ['kv-06', 'blockTable', 'slot', 'kv-12', 'kv-08'],
  dispatch: ['connector', 'meta', 'kv-14', 'kv-22'],
  wait: ['kv-21', 'kv-22', 'kv-23', 'direct', 'failure'],
  receive: ['kv-27', 'rank', 'rollback', 'kv-17'],
  resume: ['rollback', 'scheduler', 'kv-10', 'kv-30'],
  preempt: ['preempt', 'share', 'lru', 'queue'],
  layerLoad: ['layerwise', 'kv-18', 'kv-21', 'critical'],
  prefill: ['attention', 'kv-13', 'model', 'ffn', 'flash', 'quant'],
  collective: ['tp', 'pp', 'ep', 'collective', 'moe'],
  sample: ['logits', 'sampling', 'softmax', 'ttft'],
  first: ['ttft', 'sampling', 'decode'],
  handoff: ['pd', 'epd', 'kv-15', 'transfer'],
  decode: ['decode', 'attention', 'slot', 'kv-13'],
  draft: ['spec', 'mtp', 'eagle'],
  output: ['itl', 'tpot', 'sampling'],
  finish: ['save', 'kv-26', 'kv-30'],
  drain: ['kv-26', 'save', 'kv-29'],
  release: ['kv-30', 'hit', 'goodput', 'roof', 'lru'],
  reject: ['failure', 'kv-27', 'preempt'],
  save: ['save', 'kv-26', 'kv-17', 'kv-20'],
}

export function comparisonPreset(s: Scenario): { label: string; patch: Partial<Scenario> } {
  if (s.preset === 5)
    return s.model === 'mixed'
      ? { label: '全注意力', patch: { model: 'full', strategy: 'Off' } }
      : { label: '全注意力与滑窗', patch: { model: 'mixed', strategy: 'Off' } }
  if (s.preset === 7) return { label: '共享存储交接', patch: { handoff: 'shared' } }
  if (s.preset === 9) return { label: '恢复正常读取', patch: { fault: 'none' } }
  if (s.preset === 10) return { label: '逐个解码', patch: { draft: 0 } }
  if (s.preset === 4) return { label: '扩大显存池', patch: { poolMiB: 512 } }
  if (s.preset === 1 || s.preset === 2)
    return {
      label: s.preset === 1 ? '预热前缀' : '全部冷算',
      patch: s.preset === 1 ? { local: 1, host: 1, disk: 1 } : { local: 0, host: 0, disk: 0 },
    }
  return s.strategy === 'Layerwise'
    ? { label: '整块加载', patch: { strategy: 'Direct' } }
    : { label: '逐层预读', patch: { strategy: 'Layerwise' } }
}

// Use the place a mechanism first matters to the reader as the directory
// heading. The actual anchor can differ across scenarios or be absent.
export const firstPhase: Record<Kind, number> = {
  boot: 0,
  entry: 1,
  encode: 1,
  queue: 2,
  preempt: 2,
  lookup: 3,
  allocate: 4,
  dispatch: 4,
  wait: 5,
  receive: 5,
  resume: 5,
  layerLoad: 5,
  handoff: 5,
  prefill: 6,
  collective: 6,
  sample: 7,
  first: 7,
  draft: 8,
  decode: 8,
  output: 8,
  finish: 9,
  drain: 9,
  release: 9,
  save: 9,
  reject: 9,
}
export function stageFor(s: Study) {
  const id = s.id
  if (['kv-06', 'kv-07', 'kv-08', 'kv-09', 'kv-11', 'kv-12', 'kv-13', 'kv-14', 'kv-15'].includes(id))
    return 4
  if (['kv-10', 'kv-16', 'hla', 'fawa', 'boundary'].includes(id)) return 3
  if (
    [
      'direct',
      'layerwise',
      'failure',
      'kv-21',
      'kv-22',
      'kv-23',
      'kv-24',
      'kv-25',
      'kv-27',
      'kv-29',
      'critical',
      'rollback',
    ].includes(id)
  )
    return 5
  if (['kv-30', 'goodput', 'hit', 'throughput', 'tpot', 'itl', 'roof'].includes(id)) return 9
  if (['worker', 'moe', 'collective'].includes(id)) return 6
  return firstPhase[s.kinds[0]]
}

export function conditionFor(id: string, c: Scenario): Partial<Scenario> | null {
  if (['pd', 'epd'].includes(id) && c.deployment !== id) return { deployment: id as 'pd' | 'epd' }
  if (id === 'ec' && !c.media) return { media: true, mediaHit: false }
  if (['spec', 'mtp', 'eagle'].includes(id) && !c.draft) return { draft: 3, accept: 2 }
  if (['kv-06', 'swa', 'hybrid'].includes(id) && c.model !== 'mixed')
    return { model: 'mixed', strategy: 'Off' }
  if (['kv-04', 'fawa'].includes(id) && c.model !== 'v4')
    return { model: 'v4', strategy: 'Direct', platform: 'npu' }
  if (['kv-05', 'hla'].includes(id) && !['glm', 'qwen'].includes(c.model))
    return { model: 'glm', platform: 'npu', strategy: 'Direct' }
  if (id === 'mla' && c.model !== 'mla') return { model: 'mla' }
  if (['dsa', 'kv-03', 'kv-19'].includes(id) && c.model !== 'dsa') return { model: 'dsa' }
  if (['tp', 'pp', 'dp', 'ep', 'moe'].includes(id)) {
    if (id === 'tp' && c.tp === 1) return { deployment: 'parallel', tp: 2 }
    if (id === 'pp' && c.pp === 1) return { deployment: 'cluster', model: 'gqa', pp: 2, tp: 2 }
    if (id === 'dp' && c.dp === 1) return { deployment: 'cluster', dp: 2 }
    if (['ep', 'moe'].includes(id) && c.ep === 1)
      return { model: 'dsa', deployment: 'cluster', tp: 2, ep: 2 }
  }
  if (id === 'layerwise' && c.strategy !== 'Layerwise')
    return { model: 'gqa', strategy: 'Layerwise', local: 1, host: 1, disk: 1 }
  if (id === 'direct' && c.strategy !== 'Direct')
    return { model: 'gqa', strategy: 'Direct', local: 1, host: 1, disk: 1 }
  if (['failure', 'rollback', 'kv-27'].includes(id) && !['fail', 'abort'].includes(c.fault))
    return { model: 'gqa', strategy: 'Direct', fault: 'fail', local: 1, host: 1, disk: 1 }
  if (id === '3fs' && c.backend !== '3FS') return { backend: '3FS' }
  if (id === 'moon' && c.backend !== 'Mooncake') return { backend: 'Mooncake' }
  return null
}

export function eventSources(kind: Kind, c: Scenario): string[] {
  const operations: Record<Kind, string[]> = {
    boot: ['init', 'plan', 'alloc'],
    entry: ['submitInput', 'enqueue'],
    encode: ['submitInput', 'step'],
    queue: ['step', 'queue'],
    preempt: ['preempt', 'release'],
    lookup: [
      'apc',
      ...(c.strategy === 'Off'
        ? []
        : c.model === 'v4'
          ? ['fawa']
          : ['glm', 'qwen'].includes(c.model)
            ? ['state']
            : ['hash', 'credit', 'rankKey']),
    ],
    allocate: ['allocate', 'touchBlock', 'tensor'],
    dispatch:
      c.strategy === 'Layerwise'
        ? ['dispatch', 'firstLayer']
        : c.model === 'v4'
          ? ['fawa', 'segment']
          : ['glm', 'qwen'].includes(c.model)
            ? ['state', 'hla_addr']
            : ['direct', 'buildMeta', 'rankKey'],
    wait: ['schedule', 'start', 'submit'],
    receive: ['load', 'workerFeedback', 'invalid', 'mergeReceipts'],
    resume: ['resume', 'invalid', 'workerFeedback'],
    layerLoad: ['firstLayer', 'layer'],
    prefill: ['runModel', 'step'],
    collective: ['runModel', 'step'],
    sample: ['sample', 'output'],
    first: ['sample', 'output'],
    handoff: c.handoff === 'shared' ? ['sharedHandoff', 'credit'] : ['peerHandoff'],
    decode: ['queue', 'runModel', 'sample'],
    draft: ['sample', 'step'],
    output: ['output'],
    finish: ['finish', 'free'],
    drain: ['finish', 'pendingSave', 'commit'],
    release: ['mergeReceipts', 'free', 'release', 'freeBlock'],
    reject: ['failure', 'free'],
    save: ['dispatch', 'save', 'dump', 'tracker'],
  }
  return operations[kind]
}
