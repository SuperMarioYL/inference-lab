import { walkTarget } from '../debug/steps'
import { guideView, readPoint, type GuidePoint } from '../guide/story'
import { buildTour, sampleTour } from './tour'
import { clamp } from '../atlas/address'
import { parseSelection } from '../atlas/catalog'
import { initialTarget, normalizeTarget, type Target } from './inspect'
import {
  cases,
  configure,
  deployments,
  faults,
  modelNames,
  numbered,
  preset,
  resizePeers,
  samePeers,
  type Peer,
  type Scenario,
} from './scenario'
import { focusNames, eventQuery, trackedPositions, runScenario, type Focus, type RequestTrace } from './trace'
import { scenarioForStudy, studyById, studyStep } from './studies'

export type Arm = 'A' | 'B'
export type Cursor = { step: number; fraction: number }
export interface View extends Cursor {
  walk?: string
  follow?: number
  tour?: { seconds: number; practice: boolean }
  target: Target
  focus: Focus
  study: string
}
export interface Start {
  a: RequestTrace
  b?: RequestTrace
  arm: Arm
  setup: boolean
  view: View
  guide?: GuidePoint
  returnTo?: GuidePoint
}
export const targets: (keyof Target)[] = ['token', 'query', 'layer', 'group', 'rank', 'head', 'part', 'dim']

const numeric = {
  tp: [1, 2, 4, 8, 16],
  pp: [1, 2, 4],
  ep: [1, 2, 4, 8],
  dp: [1, 2, 4],
  block: [4, 16, 32, 64, 128, 256],
  draft: [0, 1, 2, 3, 4],
}
const bounds = {
  fa: [1, 16],
  sw: [1, 32],
  budget: [4, 2048],
  chunk: [4, 2048],
  poolMiB: [4, 8192],
  bandwidth: [1, 200],
  network: [1, 400],
  computeUs: [1, 150],
  local: [0, 4096],
  host: [0, 4096],
  disk: [0, 4096],
  output: [1, 64],
  window: [1, 4096],
  sparse: [1, 100],
  faultBlock: [0, 4096],
  accept: [0, 4],
}
const options = {
  model: Object.keys(modelNames),
  deployment: Object.keys(deployments),
  fault: Object.keys(faults),
  strategy: ['Off', 'Direct', 'Layerwise'],
  handoff: ['peer', 'shared'],
  backend: ['Posix', '3FS', 'Mooncake'],
  packing: ['kv-first', 'split-view', 'fused'],
  order: ['HND', 'NHD'],
  platform: ['cuda', 'npu'],
}

function readPeers(value: string) {
  const peers: Peer[] = []
  if (!value) return peers
  for (const row of value.split(',')) {
    const [id, prompt, target, decoding] = row.split('.').map(Number)
    if (
      ![id, prompt, target, decoding].every(Number.isInteger) ||
      id < 18 ||
      id > 28 ||
      peers.some((p) => p.id === id) ||
      (decoding !== 0 && decoding !== 1) ||
      prompt < 1 ||
      prompt > 4096 ||
      target < 1 + decoding ||
      target > 64
    )
      return
    peers.push({ id, prompt, target, decoding: !!decoding })
  }
  return peers
}

function readConfig(q: URLSearchParams, base: Scenario, prefix = '') {
  const patch: Partial<Scenario> = {}
  for (const [key, allowed] of Object.entries(numeric)) {
    const value = Number(q.get(prefix + key))
    if (q.has(prefix + key) && (allowed as number[]).includes(value)) Object.assign(patch, { [key]: value })
  }
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const value = Number(q.get(prefix + key))
    if (q.has(prefix + key) && Number.isInteger(value))
      Object.assign(patch, { [key]: clamp(value, min, max) })
  }
  for (const [key, list] of Object.entries(options)) {
    const val = q.get(prefix + key)
    if (val && (list as string[]).includes(val)) Object.assign(patch, { [key]: val })
  }
  for (const key of ['media', 'mediaHit', 'rewarmed'] as const)
    if (q.has(prefix + key)) patch[key] = q.get(prefix + key) === 'true'
  if (q.has(prefix + 'peers')) {
    patch.peers = readPeers(q.get(prefix + 'peers')!) ?? base.peers
  } else if (q.has(prefix + 'concurrent')) {
    patch.peers = resizePeers(base.peers, clamp(Number(q.get(prefix + 'concurrent')) || 1, 1, 12) - 1)
  }
  if (!prefix && q.has('n')) patch.input = numbered(clamp(Number(q.get('n')) || 514, 1, 4096))
  if (!prefix && q.has('changed')) {
    const max = (patch.input ?? base.input).length
    patch.edits = Array.from(
      new Set(
        q
          .get('changed')!
          .split(',')
          .map(Number)
          .filter((i) => Number.isInteger(i) && i >= 0 && i < max),
      ),
    )
  }
  // A URL delta already describes the resulting TP and DP. Do not
  // reapply the editor defaults just because the deployment changed.
  return configure(base, { tp: base.tp, dp: base.dp, ...patch })
}

function writeConfig(q: URLSearchParams, s: Scenario, base: Scenario, prefix = '') {
  for (const k of Object.keys(s) as (keyof Scenario)[]) {
    if (k === 'peers') {
      if (!samePeers(s.peers, base.peers))
        q.set(
          prefix + k,
          s.peers.map((p) => [p.id, p.prompt, p.target, Number(p.decoding)].join('.')).join(','),
        )
      continue
    }
    if (k !== 'input' && k !== 'edits' && k !== 'preset' && s[k] !== base[k]) q.set(prefix + k, String(s[k]))
  }
  if (!prefix && s.edits.length) q.set('changed', s.edits.join(','))
  if (!prefix && s.input.length !== base.input.length) q.set('n', String(s.input.length))
}
export function routeHash(
  trace: RequestTrace,
  other: RequestTrace | undefined,
  arm: Arm,
  view: View,
  setup: boolean,
) {
  const q = new URLSearchParams()
  const s = trace.scenario
  q.set('case', String(s.preset))
  writeConfig(q, s, configure(preset(s.preset), {}))
  if (view.target.preferredSlot !== undefined) q.set('offset', String(view.target.preferredSlot))
  if (setup) {
    if (view.target.token !== initialTarget(trace).token) q.set('token', String(view.target.token))
    return '#setup?' + q
  }
  if (other) {
    q.set('side', arm)
    writeConfig(q, other.scenario, s, 'b.')
  }
  q.set('step', String(view.step))
  q.set('view', view.focus)
  for (const k of targets) q.set(k, String(view.target[k]))
  if (view.fraction > 0) q.set('progress', String(view.fraction))
  if (view.study) q.set('study', view.study)
  if (view.tour && !view.study && view.follow === undefined) {
    q.set('tour', view.tour.practice ? 'practice' : 'full')
    q.set('s', String(view.tour.seconds))
  }
  if (view.follow !== undefined) q.set('follow', String(+view.follow.toFixed(5)))
  if (view.walk && !view.study && !view.tour && view.follow === undefined) {
    q.set('op', view.walk)
    return '#debug?' + q
  }
  return '#run?' + q
}

export function readRoute(hash: string, path = ''): Start {
  let [name, query] = hash.slice(1).split('?')
  if (!name && path.endsWith('/advanced.html')) name = 'boundary'
  const q = new URLSearchParams(query)
  if (name === 'guide' || (!name && !query)) {
    const a = runScenario(preset(3))
    const guide = readPoint(q)
    return { a, arm: 'A', setup: false, guide, view: guideView(a, guide) }
  }
  if (!name) name = 'debug'
  const start = clamp(Number(q.get('case')) || 3, 1, cases.length)
  const legacy = studyById(name)
  const setup = !legacy && !['home', 'map', 'split', 'run', 'debug'].includes(name)
  let config = readConfig(q, preset(start))
  let t: Partial<Target> = {}
  let study = ''
  let focus: Focus | undefined
  if (legacy || ['home', 'map', 'split'].includes(name)) {
    config = scenarioForStudy(name === 'split' ? 'pd' : name)
    study = legacy && !['follow', 'slot'].includes(name) ? name : ''
    if (name === 'home') focus = 'board'
    if (name === 'map') focus = 'engine'
    if (name === 'split') focus = 'fleet'
    if (name === 'slot') focus = 'pool'
    if (name === 'follow') focus = 'engine'
    if (name.startsWith('kv-') && query) {
      const s = parseSelection(hash)
      config = configure(config, {
        model: q.has('model') ? s.model : config.model,
        block: s.block,
        tp: s.tp,
        deployment: s.tp === 1 ? 'single' : s.tp > 8 ? 'cluster' : 'parallel',
        order: s.order,
        packing: s.kind,
        strategy: s.mode,
      })
      t = { token: s.block + s.slot, head: s.head, dim: s.dim, layer: s.layer, rank: s.rank, part: s.part }
    } else {
      if (config.block === 4) t = { token: 5, layer: 2, head: 0, dim: 1 }
      if (q.has('token')) t.token = Number(q.get('token'))
      if (q.has('layer')) t.layer = Number(q.get('layer'))
    }
    if (name === 'kv-06') t = { ...t, layer: 4, group: 1 }
  } else {
    for (const k of targets) if (q.has(k)) t[k] = Number(q.get(k))
    const lens = q.get('view') ?? ''
    if (Object.hasOwn(focusNames, lens)) focus = lens as Focus
    study = studyById(q.get('study') ?? '')?.id ?? ''
  }
  const a = runScenario(config)
  const b =
    (name === 'run' || name === 'debug') && q.has('side')
      ? runScenario(readConfig(q, config, 'b.'))
      : name === 'debug'
        ? pairedRun(a)
        : undefined
  const arm = b && q.get('side') === 'B' ? 'B' : 'A'
  const run = arm === 'B' ? b! : a
  const requestedStep = Number(q.get('step') ?? 1)
  const requestedTour = q.get('tour')
  const follow = parseFloat(q.get('follow') ?? '')
  const activeTour =
    !study && !setup && !Number.isFinite(follow) && (requestedTour === 'full' || requestedTour === 'practice')
  const requestedSeconds = Number(q.get('s'))
  const first = name === 'debug' ? walkTarget(run) : initialTarget(run)
  const plan = activeTour ? buildTour(run, first.token, first.rank) : null
  const seconds =
    plan && Number.isFinite(requestedSeconds) ? Math.min(plan.duration, Math.max(0, requestedSeconds)) : 0
  const sample = plan ? sampleTour(plan, seconds, run) : null
  const event =
    sample?.event ??
    (legacy && name !== 'follow'
      ? studyStep(run, legacy)
      : run.events[clamp(Number.isInteger(requestedStep) ? requestedStep : 1, 0, run.events.length - 1)])
  if (name.startsWith('kv-') && q.has('page')) {
    const old = parseSelection(hash)
    const binding = event.state.pages.find((p) => p.id === old.page && p.group === 0)
    if (binding) t.token = binding.block * config.block + old.slot
  }
  const positions = trackedPositions(run, event)
  const target = normalizeTarget(run, { ...first, query: eventQuery(run, event), ...t })
  target.token = Math.min(target.token, positions - 1)
  target.query = Math.min(target.query, positions - 1)
  const offset = Number(q.get('offset'))
  if (q.has('offset') && Number.isInteger(offset) && offset >= 0 && offset < run.scenario.block)
    target.preferredSlot = offset
  const progress = parseFloat(q.get('progress') ?? '')
  const fraction =
    sample?.fraction ?? (Number.isFinite(progress) ? Math.max(0, Math.min(0.999999, progress)) : 0)
  return {
    a,
    b,
    arm,
    setup,
    returnTo: q.has('lesson') ? readPoint(q) : undefined,
    view: {
      step: event.id,
      ...(name === 'debug' && !study ? { walk: q.get('op') || event.kind } : {}),
      ...(!study && !setup && Number.isFinite(follow) ? { follow } : {}),
      ...(plan ? { tour: { seconds, practice: requestedTour === 'practice' } } : {}),
      fraction,
      focus: setup
        ? ['parallel', 'single'].includes(config.deployment)
          ? 'board'
          : 'fleet'
        : (sample?.event.focus ?? focus ?? legacy?.focus ?? event.focus),
      study,
      target,
    },
  }
}

export function pairedRun(a: RequestTrace) {
  const c = a.scenario
  if (c.preset === 5 && ['full', 'mixed'].includes(c.model))
    return runScenario(configure(c, { model: c.model === 'full' ? 'mixed' : 'full', strategy: 'Off' }))
  if (c.preset === 8 && c.strategy === 'Layerwise') return runScenario(configure(c, { strategy: 'Direct' }))
}
