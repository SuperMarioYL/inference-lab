import { describe, it, expect } from 'vitest'
import {
  cases,
  configure,
  preset,
  numbered,
  planModel,
  modelNames,
  type Scenario,
} from '../src/flow/scenario'
import {
  alignEvent,
  attentionRow,
  firstDifference,
  initialTarget,
  inspectTarget,
  normalizeTarget,
} from '../src/flow/inspect'
import { readSpan, writesFor, blockTransfers, positionStatus } from '../src/flow/access'
import { buildFollow, findCopy, sampleFollow } from '../src/flow/follow'
import { objectHistory } from '../src/flow/lineage'
import { remapTarget } from '../src/flow/inspect'
import {
  eventQuery,
  trackedPositions,
  eventAt,
  runScenario,
  type Kind,
  type RequestTrace,
} from '../src/flow/trace'
import { readRoute, routeHash } from '../src/flow/navigation'
import { studies } from '../src/flow/studies'
import { MiB, bf16Bits, bf16Value } from '../src/atlas/address'
import { dot, norm } from '../src/sim/math'
import { pageKey } from '../src/flow/resources'
import { r17 as cpu } from './fixtures/anatomy.json'
import {
  r17 as methods,
  r17_events as receipts,
  r17_lifecycle as lifetime,
} from '../src/atlas/evidence/boundary.json'

const run = (patch: Partial<Scenario> = {}, n = 3) => runScenario(configure(preset(n), patch))
function step(t: RequestTrace, k: Kind) {
  return t.events.find((e) => e.kind === k)!
}

describe('R17 from ingress to release', () => {
  it('allocates targets only after lookup, makes progress for other requests and recovers the verified prefix', () => {
    const r = run(),
      q = step(r, 'lookup'),
      w = step(r, 'wait'),
      v = step(r, 'resume')
    expect(r.input).toHaveLength(514)
    expect(r.prefix.sources).toEqual(['HBM', 'DRAM', 'SSD', 'compute', 'compute'])
    expect([r.prefix.local, r.prefix.queried, r.prefix.credit]).toEqual([
      methods.direct.local,
      methods.direct.raw,
      methods.direct.credit,
    ])
    expect(q.state.pages.map((p) => p.block)).toEqual([0])
    expect(w.state).toMatchObject({
      accounted: receipts.pending.cursor,
      ready: 128,
      status: 'WAITING_FOR_REMOTE_KVS',
    })
    expect(w.state.transferring).toEqual([1, 2])
    expect(w.state.others.some((row) => row.used > 0 && row.status === 'Decode')).toBe(true)
    expect(v.state.ready).toBe(receipts.ok.cursor)
    expect(r.recomputed).toBe(130)
    expect(r.events.filter((e) => e.kind === 'prefill')).toHaveLength(3)
    expect(r.outputAt).toHaveLength(4)
    expect(r.events.filter((e) => e.kind === 'decode')).toHaveLength(3)
    expect(step(r, 'finish').state.processed).toBe(517)
    expect(step(r, 'finish').state.pages).toHaveLength(5)
    expect(step(r, 'drain').end).toBeCloseTo(r.saveEnd)
    expect(r.events.at(-1)!.state.pages).toHaveLength(0)
    expect(r.events.at(-1)!.state.written).toEqual([3])
  })
  it('distinguishes per-rank and aggregate byte counts', () => {
    const r = run(),
      copies = r.tasks.filter((t) => t.kind === 'h2d'),
      reads = r.tasks.filter((t) => t.kind === 'read')
    expect(copies).toHaveLength(4)
    expect(copies.filter((t) => t.rank === 0).reduce((sum, t) => sum + t.bytes!, 0)).toBe(
      receipts.ok.success_bytes,
    )
    expect(reads.map((t) => [t.rank, t.block, t.bytes])).toEqual([
      [0, 2, 8 * MiB],
      [1, 2, 8 * MiB],
    ])
    expect(copies.find((t) => t.rank === 0 && t.block === 2)!.start).toBeCloseTo(reads[0].end)
    expect(r.tasks.some((t) => t.kind === 'read' && t.block === 1)).toBe(false)
  })
  it('reproduces the same V on the two code-derived layouts and transfer modes', () => {
    for (const c of cpu) {
      const r = run({ order: c.order as 'HND' | 'NHD', strategy: c.strategy as 'Direct' | 'Layerwise' })
      const at = inspectTarget(r, step(r, 'allocate'), initialTarget(r))
      expect(at).toMatchObject({
        block: 1,
        slot: 5,
        linearSlot: 901,
        ref: { id: 7, generation: 1 },
        fileOffset: c.offset,
      })
      expect(at.geometry).toMatchObject({
        shape: c.shape,
        objectSize: c.block_bytes,
        shardSize: c.shard_bytes,
      })
      expect(at.bits).toBe(bf16Bits(r.model.projections(133,16,3).kv[1].output[64]))
      expect(at.usable).toBe(false)
      if (c.order === 'NHD') expect(at.device).toBe(923520)
      expect(inspectTarget(r, step(r, 'release'), initialTarget(r)).device).toBeNull()
    }
  })
  it('separates terminal receipt, rollback, later recomputation and abort', () => {
    const failed = run({ fault: 'fail' })
    expect(step(failed, 'receive').state.invalid).toHaveLength(receipts.error.invalid)
    expect(step(failed, 'resume').state).toMatchObject({
      accounted: 128,
      ready: 128,
      failed: true,
      need: 386,
    })
    expect(failed.recomputed).toBe(386)
    const aborted = run({ fault: 'abort' })
    expect(aborted.first).toBeNull()
    expect(aborted.events.at(-1)!.state.pages).toHaveLength(0)
    expect(aborted.events.some((e) => e.kind === 'prefill')).toBe(false)
  })
  it('suppresses phantom paths and honors continuous hits', () => {
    for (const c of [{ fault: 'missing' }, { fault: 'rank' }, { strategy: 'Off' }] as const) {
      const r = run(c)
      expect(r.events.some((e) => e.kind === 'wait')).toBe(false)
      expect(r.tasks.filter((t) => t.kind === 'read' || t.kind === 'h2d')).toHaveLength(0)
      expect(r.recomputed).toBe(386)
    }
    const r = run({ fault: 'missing', faultBlock: 2 })
    expect(r.prefix.credit).toBe(128)
    expect(r.tasks.some((t) => t.kind === 'read')).toBe(false)
  })
  it('interleaves layer loads with compute, issues each necessary shard once', () => {
    const t = run({}, 8)
    expect(t.prefix.credit).toBe(methods.layer.credit)
    expect(t.events.some((e) => e.state.status === 'WAITING_FOR_REMOTE_KVS')).toBe(false)
    const blocks = t.tasks.filter((s) => s.kind === 'h2d' && s.rank === 0)
    expect(blocks).toHaveLength(64)
    const computing = t.tasks.find((t) => t.kind === 'compute' && t.layer === 0)!
    expect(blocks.some((op) => op.layer === 1 && op.start < computing.end)).toBe(true)
    for (const op of blocks) {
      const used = t.tasks.find((e) => e.layer === op.layer && e.kind === 'compute')!
      expect(op.end).toBeLessThanOrEqual(used.start + 1e-9)
    }
    expect(run({ fault: 'slow' }, 8).end).toBeGreaterThan(t.end)
  })
})

describe('groups and routes', () => {
  it('tracks layer → group → page while preserving the token, not the original physical ID', () => {
    const a = run({}, 5),
      b = run({ model: 'mixed' }, 5)
    expect(a.plan.groups).toHaveLength(1)
    expect(b.plan.groups.map((g) => g.labels)).toEqual([['F0', 'F1'], ['W0', 'W2'], ['W1']])
    expect(b.plan.groups.map((g) => g.width)).toEqual([2, 2, 2])
    const t = initialTarget(b),
      fa = normalizeTarget(b, t, { layer: 0 })
    expect(t.token).toBe(133)
    const early = b.events.find((e) => e.state.pages.some((p) => p.group === 1 && p.block === 1))!
    const last = step(b, 'sample')
    expect(inspectTarget(b, early, t)).toMatchObject({ visible: false, slot: 5 })
    expect(inspectTarget(b, early, t).ref).toBeDefined()
    expect(inspectTarget(b, last, t).ref).toBeUndefined()
    expect(inspectTarget(b, last, fa).ref).toBeDefined()
    expect(attentionRow(b, t).weight).toBe(0)
    expect(attentionRow(b, fa).weight).toBeGreaterThan(0)
    expect(firstDifference(a, b)?.kind).toBe('boot')
  })
  it('separates a shared store handoff from independent P/D transport and includes E only when requested', () => {
    const direct = run({}, 7),
      via = run({ handoff: 'shared' }, 7),
      epd = run({}, 10)
    const p = step(direct, 'wait').state.pages[0],
      d = step(direct, 'handoff').state.pages[0]
    expect(pageKey(p, 0)).not.toBe(pageKey(d, 0))
    expect(direct.tasks.some((x) => x.kind === 'send' && x.source === 'P')).toBe(true)
    expect(direct.tasks.some((x) => x.kind === 'read' && x.engine === 'D')).toBe(false)
    expect(via.tasks.some((x) => x.kind === 'read' && x.engine === 'D')).toBe(true)
    expect(via.events.findIndex((e) => e.kind === 'first')).toBeGreaterThan(
      via.events.findIndex((e) => e.kind === 'handoff'),
    )
    expect(epd.events.some((e) => e.kind === 'encode')).toBe(true)
    expect(epd.events.filter((e) => e.kind === 'handoff')).toHaveLength(2)
    expect(step(epd, 'draft').verification).toEqual({ proposed: 2, accepted: 2 })
  })
  it('separates parallel draft verification from the positions confirmed for decode', () => {
    const r = run({ accept: 1 }, 10)
    const check = step(r, 'draft')
    expect(check.verification).toEqual({ proposed: 2, accepted: 1 })
    expect(check.state.scheduled).toBe(3)
    expect(r.events[check.id + 1].work).toEqual([514, 516])
    expect(step(r, 'output').state.generated).toHaveLength(3)
  })
  it('preempts on a genuine capacity shortage, preserves unique page generations and terminates if no space', () => {
    const t = run({}, 4)
    expect(t.events.filter((e) => e.kind === 'preempt').length).toBeGreaterThan(0)
    expect(t.events.every((e) => e.state.occupied < t.plan.pages)).toBe(true)
    expect(t.events.some((e) => e.state.pages.some((p) => p.generation > 1))).toBe(true)
    const tiny = run({ poolMiB: 8 })
    expect(tiny.events.map((e) => e.kind)).toContain('reject')
    expect(tiny.outputAt).toHaveLength(0)
  })
  it('uses the layout selected by model and platform, and respects unsupported combinations', () => {
    expect(run({ model: 'v4', pp: 4, strategy: 'Layerwise' }).scenario).toMatchObject({
      pp: 1,
      strategy: 'Direct',
      block: 128,
    })
    expect(run({ model: 'mixed' }).scenario.strategy).toBe('Off')
    expect(planModel(configure(preset(), { model: 'glm', platform: 'npu', tp: 1 })).poolWidth).toBe(
      56541184,
    )
    const a = run({
      model: 'glm',
      platform: 'npu',
      tp: 8,
      input: numbered(3074),
      local: 0,
      host: 2,
      disk: 2,
      poolMiB: 512,
    })
    const b = runScenario({ ...a.scenario, fault: 'state' })
    expect(a.prefix.credit - b.prefix.credit).toBe(a.plan.alignment)
  })
  it('uses semantic comparisons and flags an absent load instead of pairing by milliseconds', () => {
    const a = run(),
      b = run({ fault: 'fail' }),
      c = run({ strategy: 'Off' })
    expect(firstDifference(a, b)?.kind).toBe('receive')
    expect(alignEvent(step(a, 'wait'), c).skipped).toBe(true)
    expect(alignEvent(step(a, 'first'), b).id).toBe(step(b, 'first').id)
    expect(firstDifference(a, run())).toBeNull()
    expect(run({ bandwidth: 2 }).first!).toBeGreaterThan(a.first!)
  })
  it('can replay every preset without hidden time or address drift', () => {
    for (const [index] of cases.entries()) {
      const a = run({}, index + 1),
        b = run({}, index + 1)
      expect(a).toEqual(b)
      expect(a.events[1].kind).toBe('entry')
      expect(a.events.at(-1)!.kind).toBe('release')
      expect(a.outputAt).toHaveLength(a.scenario.output)
      for (const e of a.events) {
        expect(eventAt(a, e.at).id).toBe(e.id)
        expect(e.end).toBeGreaterThan(e.at)
        expect(new Set(e.state.pages.map((ref) => ref.id)).size).toBe(e.state.pages.length)
        expect(e.state.used).toBeLessThanOrEqual(a.scenario.budget)
        for (const task of e.tasks) {
          expect(a.tasks[task].end).toBeGreaterThan(e.at)
          expect(a.tasks[task].start).toBeLessThan(e.end)
        }
      }
    }
    for (const model of Object.keys(modelNames) as Scenario['model'][]) {
      const r = run({ model })
      for (const group of r.plan.groups) expect(group.page).toBeGreaterThanOrEqual(0)
    }
  })
  it.each(studies)('resolves the original bookmark $id', (s) => {
    const result = readRoute('#' + s.id)
    expect(result.setup).toBe(false)
    expect(result.a.events[result.view.step]).toBeDefined()
  })
  it('round trips comparison coordinates', () => {
    expect(studies).toHaveLength(126)
    const a = run(),
      b = run({ model: 'mixed', fa: 4, sw: 6 })
    const view = {
      step: 4,
      fraction: 0,
      study: 'kv-06',
      target: initialTarget(b),
      focus: 'layout' as const,
    }
    const fresh = readRoute(routeHash(a, b, 'B', view, false))
    expect(fresh.view).toMatchObject(view)
    expect(fresh.b!.plan.groups).toEqual(b.plan.groups)
  })
})

it('edits affect the first changed full block, leave unsealed tails out and preserve rank namespaces', async () => {
  const { replayKeys } = await import('../src/flow/inspect')
  const a = run(),
    b = run({ edits: [133] }),
    t = initialTarget(a)
  expect(replayKeys(a, t)?.parent).toBe(replayKeys(b, t)?.parent)
  expect(replayKeys(a, t)?.request).not.toBe(replayKeys(b, t)?.request)
  expect(replayKeys(a, t)?.rank).not.toBe(replayKeys(a, { ...t, rank: 1 })?.rank)
  expect(b.prefix).toMatchObject({ local: 128, credit: 0 })
  expect(b.recomputed).toBe(386)
  expect(run({ edits: [5] }).recomputed).toBe(514)
  expect(run({ edits: [512] }).prefix).toEqual(a.prefix)
  const little = readRoute('#slot').a
  expect(little.prefix).toMatchObject({ local: 4, credit: 8 })
  expect(runScenario({ ...little.scenario, edits: [5] }).recomputed).toBe(14)
})
it('keeps the required speculative tail and checks extended manifest rows and PP boundaries', async () => {
  const { layoutManifest, readManifest } = await import('../src/atlas/manifest')
  const t = run({ draft: 3, strategy: 'Layerwise', local: 2, host: 1, disk: 1 })
  expect(t.prefix.credit).toBe(253)
  const r = run({ pp: 2 })
  const query = normalizeTarget(r, initialTarget(r), { token: 513 })
  const info = inspectTarget(r, step(r, 'sample'), query)
  expect(info.ref!.id).toBeGreaterThan(7)
  const file = layoutManifest(info.geometry!, info.bits!, 'synthetic')
  expect(file).toMatchObject({ layers: 16, deviceRows: 64 })
  expect(readManifest(JSON.stringify(file))).toEqual(file)
  expect(() => readManifest(JSON.stringify({ ...file, deviceRows: 7 }))).toThrow()
})

it('derives the lifetime of the selected block from events and preserves producer pages during handoff', async () => {
  const r = run()
  const t = initialTarget(r)
  const b1 = objectHistory(r, t),
    b2 = objectHistory(r, { ...t, token: 261 })
  expect(b1.some((e) => e.title === 'Posix → DRAM')).toBe(false)
  expect(b2.some((e) => e.title === 'Posix → DRAM')).toBe(true)
  expect(b1.some((e) => e.query === 513 && e.event.kind === 'prefill' && e.event.work?.[0] === 512)).toBe(
    true,
  )
  const pd = run({}, 7)
  const e = step(pd, 'handoff')
  expect(e.state.senderPages.length).toBeGreaterThan(0)
  expect(e.state.senderPages[1]).toMatchObject({ pool: 'P', id: 7 })
  expect(e.state.pages[1]).toMatchObject({ pool: 'D', id: 7 })
  expect(pd.events.at(-1)!.state.senderPages).toHaveLength(0)
  expect(objectHistory(pd, t).some((s) => s.title === 'P 端归还引用' && s.event.id > e.id)).toBe(true)
})

it('preserves a paused task and the zero-based planning step in shared URLs', () => {
  const a = run({ deployment: 'single' })
  const b = run({ deployment: 'parallel', tp: 1, dp: 2 })
  const v = { step: 0, fraction: 0, focus: 'board' as const, target: initialTarget(a), study: '' }
  const boot = readRoute(routeHash(a, b, 'A', v, false))
  expect(boot.view.step).toBe(0)
  expect(boot.b!.scenario).toMatchObject({ tp: 1, dp: 2 })
  const pause = { ...v, step: 6, fraction: 0.375, focus: 'transfer' as const }
  expect(readRoute(routeHash(a, b, 'A', pause, false)).view).toEqual(pause)
})

it('keeps each TP rank and PP stage addressable on long layerwise runs', async () => {
  const { involvesRank } = await import('../src/flow/trace')
  const r = run({
    strategy: 'Layerwise',
    block: 16,
    input: numbered(2050),
    host: 0,
    disk: 127,
    tp: 4,
    pp: 2,
  })
  const touched = r.tasks.filter((t) => t.kind === 'read' && t.layer === 16 && t.block === 1)
  expect(touched.filter((t) => involvesRank(t, 7))).toHaveLength(1)
  expect(touched.filter((t) => involvesRank(t, 3))).toHaveLength(0)
  expect(r.storageRead).toBe(127 * r.plan.objectBytes * r.plan.rankCount)
  expect(r.h2d).toBe(r.storageRead)
})

it('pairs actual prefill spans and avoids a query attribution when that row was already cached', async () => {
  const a = run({ strategy: 'Off' }),
    b = run()
  const chunk = step(a, 'prefill')
  expect(chunk.work).toEqual([128, 192])
  expect(alignEvent(chunk, b).skipped).toBe(true)
  const events = objectHistory(b, { ...initialTarget(b), query: 133 })
  expect(events.some((e) => e.query === 133)).toBe(false)
  const shared = run({ handoff: 'shared' }, 7)
  const reads = shared.tasks.filter((t) => t.engine === 'D' && t.kind === 'read')
  expect(reads.map((t) => t.block)).toEqual([0, 1, 2, 3])
  expect(shared.storageRead).toBe(80 * MiB)
  expect(shared.events.find((e) => e.state.engine === 'D')!.kind).toBe('lookup')
})

it('matches the explicit RoPE product, preserves a diagonal score and normalizes with temperature', () => {
  const r = run(),
    t = initialTarget(r)
  const rotated = attentionRow(r, t, true, 0.5)
  expect(rotated.score).toBeCloseTo(rotated.product / Math.sqrt(rotated.width), 10)
  expect(rotated.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10)
  const raw = attentionRow(r, t, false)
  expect(raw.score).not.toBeCloseTo(rotated.score, 5)
  expect(raw.scores.at(-1)).toBeCloseTo(rotated.scores.at(-1)!, 1)
  expect(Math.max(...attentionRow(r, t, false, 3).weights)).toBeLessThan(Math.max(...raw.weights))
  const future = attentionRow(r, { ...t, query: 128 })
  expect(future.weight).toBe(0)
  expect(future.score).toBe(-Infinity)
})

it('resolves old KV coordinates on the current block table and preserves the mixed preset', () => {
  const map = readRoute('#kv-17?page=2&slot=7')
  expect(map.view.target.token).toBe(263)
  expect(readRoute('#kv-06?slot=3').a.scenario.model).toBe('mixed')
  expect(readRoute('#run?case=3&step=2&token=900&query=900').view.target).toMatchObject({
    token: 513,
    query: 513,
  })
})

describe('R17 / position 134', () => {
  it('distinguishes the binding, the copied bytes and the shared receipt using the pinned Direct methods', () => {
    const r = run()
    const t = initialTarget(r)
    const dispatch = step(r, 'dispatch'),
      wait = step(r, 'wait')
    const info = inspectTarget(r, wait, t)
    const ops = blockTransfers(r, wait, t)
    expect(dispatch.state.accounted).toBe(384)
    expect(dispatch.state.ready).toBe(128)
    expect(inspectTarget(r, dispatch, t).state).toBe('待提交')
    expect([dispatch.state.transferring, dispatch.state.lastGrant]).toEqual(lifetime.success.load)
    const copy = ops.find((op) => op.block === 1 && op.kind === 'h2d')!
    expect(positionStatus(r, wait, t, info, ops, wait.at)).toContain('等待复制')
    expect(positionStatus(r, wait, t, info, ops, (copy.start + copy.end) / 2)).toContain('50%')
    const done = eventAt(r, copy.end)
    expect(positionStatus(r, wait, t, info, ops, copy.end)).toContain('待整批回执')
    expect(done.state.ready).toBe(128)
    expect(inspectTarget(r, done, t).usable).toBe(false)
    expect(inspectTarget(r, step(r, 'receive'), t).usable).toBe(true)
    expect(r.events.filter((e) => e.kind === 'save')).toHaveLength(1)
    const save = step(r, 'save')
    expect(save.state.processed).toBe(512)
    expect([save.state.pages.find((p) => p.block === 3)!.id]).toEqual(lifetime.success.dump[0][2])
    expect(step(r, 'drain').state.pages.some((ref) => ref.id === 7)).toEqual(lifetime.success.defer)
    const gone = inspectTarget(r, step(r, 'release'), t)
    expect(gone.returned).toMatchObject({ id: 7, generation: 1 })
    expect(gone.ref).toBeUndefined()
    expect(gone.device).toBeNull()
    expect(gone.usable).toBe(false)
  })
  it('follows all six causal uses at the same allocation while appending to two other pages', () => {
    const r = run(),
      t = initialTarget(r)
    const work = r.events.filter((e) => e.work)
    const queries = work.map((e) => eventQuery(r, e) + 1)
    expect(queries).toEqual([448, 512, 514, 515, 516, 517])
    expect(work.map((e) => readSpan(r, e, t)?.candidates)).toEqual([64, 64, 2, 1, 1, 1])
    expect(work.every((e) => readSpan(r, e, t)?.binding.id === 7 && !readSpan(r, e, t)?.created)).toBe(true)
    expect(work.map((e) => writesFor(r, e, 0).map((w) => [w.ref.id, w.from, w.to]))).toEqual([
      [[6, 0, 64]],
      [[6, 64, 128]],
      [[11, 0, 2]],
      [[11, 2, 3]],
      [[11, 3, 4]],
      [[11, 4, 5]],
    ])
    expect(
      objectHistory(r, t)
        .filter((s) => s.query !== undefined)
        .map((s) => s.query! + 1),
    ).toEqual(queries)
    expect(trackedPositions(r, step(r, 'first'))).toBe(514)
    expect(trackedPositions(r, step(r, 'decode'))).toBe(515)
    expect(trackedPositions(r, step(r, 'release'))).toBe(517)
    expect(r.events.filter((e) => e.work && e.kind === 'decode').map((e) => r.tokens[e.work![0]])).toEqual(
      step(r, 'release').state.generated.slice(0, -1),
    )
  })
  it('links the byte value, the normalized attention contribution and the actual sampled sequence', () => {
    const r = run(),
      t = initialTarget(r)
    const a = attentionRow(r, t)
    expect(a.values[133]).toBe(bf16Value(inspectTarget(r,step(r,'resume'),t).bits!))
    expect(a.contributions[133]).toBeCloseTo(a.weight * a.values[133], 12)
    const f = r.model.forward(513)
    expect(a.result).toBeCloseTo(f.heads[3*r.model.queries][64], 12)
    expect(r.readouts[0].projection.input).toEqual(norm(f.hidden))
    expect(r.readouts.map((sample) => sample.id)).toEqual(step(r, 'release').state.generated)
    for (const sample of r.readouts) {
      const best = sample.candidates[0]
      expect(best.value).toBeCloseTo(dot(sample.projection.input,sample.projection.weights[best.id-300]), 12)
      expect(sample.candidates.reduce((s, x) => s + x.probability, 0)).toBeCloseTo(1, 10)
      expect(sample.id).toBe(best.id)
    }
    const moved = run({ tp: 4, pp: 2, order: 'HND', strategy: 'Off' })
    const target = remapTarget(r, moved, t)
    expect(target).toMatchObject({ head: 1, rank: 5, layer: 16 })
    expect(attentionRow(moved, target).result).toBeCloseTo(a.result, 12)
    expect(moved.tokens).toEqual(r.tokens)
    const changed = run({ edits: [133] })
    expect(changed.readouts[0].projection.input).not.toEqual(r.readouts[0].projection.input)
    expect(changed.readouts[0].candidates[0].value).not.toBe(r.readouts[0].candidates[0].value)
  })
  it('follows the failed position into recomputation without scheduling a spurious dump', () => {
    const f = run({ fault: 'fail' }),
      t = initialTarget(f)
    expect([...step(f, 'receive').state.invalid].sort()).toEqual(lifetime.io_error.invalid)
    const retry = step(f, 'prefill')
    expect(retry.work).toEqual([128, 192])
    expect(readSpan(f, retry, t)).toMatchObject({ created: true, start: 133, end: 192 })
    expect(inspectTarget(f, step(f, 'first'), t).source).toBe('失败后重算')
    expect(f.events.filter((e) => e.kind === 'save')).toEqual(lifetime.io_error.dump)
    expect(f.events.some((e) => e.kind === 'drain')).toBe(lifetime.io_error.defer)
    expect(f.tokens).toEqual(run().tokens)
    expect(f.recomputed).toBe(386)
  })
})

describe('Continuous KV follow', () => {
  function follow(trace: RequestTrace, t = initialTarget(trace)) {
    const copy = findCopy(trace, t)
    expect(copy).toBeDefined()
    return buildFollow(trace, t, copy!)!
  }
  it('uses one generation of P7 and the real H2D and receipt times before Q514', () => {
    const r = run(),
      p = follow(r)
    expect(p.identity).toBe('M/DP0/R0/KV/P7@1')
    expect(p.read).toBeUndefined()
    expect(p.copy.bytes).toBe(8 * MiB)
    const middle = sampleFollow(p, 1)
    expect(middle.load).toBeCloseTo(0.5)
    expect(middle.time).toBeCloseTo((p.copy.start + p.copy.end) / 2)
    const arrival = sampleFollow(p, 2)
    expect(arrival.time).toBe(p.copy.end)
    expect(arrival.status).toBe('waiting')
    expect(arrival.leg).toMatchObject({ block: 2, kind: 'read' })
    expect(arrival.event.state).toMatchObject({ ready: 128, accounted: 384 })
    const receipt = sampleFollow(p, 3)
    expect(receipt.status).toBe('ready')
    expect(receipt.event.state.ready).toBe(384)
    const end = sampleFollow(p, 8)
    expect(end.event.work).toEqual([512, 514])
    expect(end.time).toBe(sampleFollow(p, 5).time)
    expect(pageKey(end.reading!.binding, 0)).toBe(p.identity)
    expect(sampleFollow(p, 1)).toEqual(middle)
  })
  it('uses the matching address and full softmax row when the head or channel changes', () => {
    const r = run(),
      t = initialTarget(r),
      p = follow(r, t)
    expect(p.k.indices).toEqual([5, 3, 64])
    expect([p.kg.segmentIndex, p.vg.segmentIndex, p.k.linearSlot]).toEqual([32, 33, 901])
    expect(p.vg.fileOffset).toBe(4331392)
    expect(p.values[64]).toBe(p.row!.values[133])
    expect(p.row!.weight).toBeCloseTo(0.0004593581, 9)
    expect(p.row!.contributions[133]).toBeCloseTo(-0.000113942, 8)
    expect(p.row!.result).toBeCloseTo(0.2285707, 7)
    const q = follow(r, { ...t, query: 512 })
    expect(q.values).toEqual(p.values)
    expect(q.row!.weight).toBeCloseTo(0.0014179, 7)
    const other = follow(r, { ...t, head: 1, dim: 89 })
    expect(other.values[89]).toBe(other.row!.values[133])
    expect(other.values[89]).not.toBe(p.values[64])
    expect(other.identity).toBe(p.identity)
  })
  it('only visits real external legs and never consumes an invalid or unbound page', () => {
    const r = run(),
      t = initialTarget(r),
      disk = follow(r, { ...t, token: 261 })
    expect(disk.first).toBe(-1)
    expect(sampleFollow(disk, -1).time).toBe(disk.read?.start)
    expect(sampleFollow(disk, 2).status).toBe('ready')
    expect(disk.page).toBe('P2')
    for (const token of [5, 389, 513]) expect(findCopy(r, { ...t, token })).toBeUndefined()
    expect(findCopy(run({ strategy: 'Off' }), t)).toBeUndefined()
    expect(findCopy(run({ strategy: 'Layerwise' }), t)).toBeUndefined()
    for (const fault of ['fail', 'abort'] as const) {
      const failed = follow(run({ fault }))
      expect(failed.row).toBeNull()
      expect(sampleFollow(failed, 8)).toMatchObject({ u: 3, status: 'invalid' })
    }
  })
})
