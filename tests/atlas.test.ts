import { describe, expect, it } from 'vitest'
import anatomy from './fixtures/anatomy.json'
import capacity from '../src/atlas/evidence/capacity.json'
import hybrid from '../src/atlas/evidence/hybrid.json'
import boundary from '../src/atlas/evidence/boundary.json'
import native from '../src/atlas/evidence/native.json'
import {
  address,
  initialSelection,
  normalizeSelection,
  decodeAddress,
  profiles,
  KiB,
  MiB,
  GiB,
  sampleBits,
  sampleFile,
  sampleWindow,
  bf16Bits,
  bf16Value,
  bytePair,
  type Selection,
  type Profile,
} from '../src/atlas/address'
import { parseCounters, inspectCounters } from '../src/atlas/counters'
import { layoutManifest, readManifest } from '../src/atlas/manifest'
import { sources, topics, traceHash, parseSelection, ucmRef, vllmRef } from '../src/atlas/catalog'
import {
  groupPlan,
  alignSpec,
  ghostSlots,
  hybridCapacity,
  resume,
  signature,
  packedFormats,
  packedTransfer,
} from '../src/atlas/planning'
import {
  baselineIO,
  ioPlan,
  directCost,
  readPlanCsv,
  publication,
  scheduleIO,
  submissionCost,
} from '../src/atlas/io'

const trace = (patch: Partial<Selection> = {}) =>
  address(normalizeSelection({ ...initialSelection, ...patch }))

describe('KV identity and address geometry', () => {
  it('agrees with 12 CPU layout extractions and temporary-file pread checks', () => {
    expect([anatomy.ucm, anatomy.vllm]).toEqual([ucmRef, vllmRef])
    expect(anatomy.cases).toHaveLength(12)
    for (const c of anatomy.cases) {
      const a = trace({ kind: c.kind, order: c.order, mode: c.strategy } as Partial<Selection>)
      expect(a.shape).toEqual(c.shape)
      expect(a.blockStride).toBe(c.first_stride)
      expect(a.realSegments / a.shardCount).toBe(c.segments)
      expect(a.copySize).toBe(c.segment_bytes)
      expect(a.shardSize).toBe(c.shard_bytes)
      expect(a.objectSize).toBe(c.block_bytes)
      expect(a.fileOffset).toBe(c.offset)
      expect(bytePair(sampleBits(a.s)).replace(' ', '')).toBe(c.element_hex)
      expect(ioPlan(a, baselineIO).cold).toBe(c.preads)
    }
  })
  it('separates the view base, page step and payload size', () => {
    const split = trace({ kind: 'split-view' })
    const packed = trace({ kind: 'fused' })
    expect(split.blockStride).toBe(512 * KiB)
    expect(split.copySize).toBe(256 * KiB)
    expect(split.viewSpan).toBe(3840 * KiB)
    expect(split.allocationOffset).toBe(packed.allocationOffset)
    expect(split.deviceOffset).not.toBe(packed.deviceOffset)
    expect(split.fileOffset).toBe(8661888)
    expect(trace({ page: 0, tp: 1 }).fileOffset).toBe(split.fileOffset)
    const hnd = trace({ order: 'HND' })
    expect(hnd.fileOffset).toBe(8750464)
    expect(decodeAddress(hnd, split.fileOffset)).toMatchObject({ coord: { slot: 43, head: 0, dim: 64 } })
  })
  it('round trips both bytes of every component, including last elements and padding boundaries', () => {
    for (const model of Object.keys(profiles) as Profile[]) {
      const p = trace({ model })
      for (const [part, c] of p.parts.entries()) {
        for (const mode of ['Direct', 'Layerwise'] as const) {
          const a = trace({
            model,
            mode,
            part,
            block: 16,
            order: 'HND',
            layer: p.profile.layers - 1,
            slot: 15,
            head: p.heads - 1,
            dim: c.width - 1,
          })
          const { layer, slot, head, dim } = a.s
          for (const lane of [0, 1]) {
            expect(decodeAddress(a, a.fileOffset + lane)).toMatchObject({
              kind: 'value',
              lane,
              coord: { part, layer, slot, head, dim },
            })
          }
          expect(decodeAddress(a, a.objectSize).kind).toBe('outside')
          if (a.pad) expect(decodeAddress(a, a.logicalShard).kind).toBe('padding')
        }
      }
    }
    const tiny = trace({ model: 'narrow', block: 16, mode: 'Layerwise' })
    expect(tiny.objectSize).toBe(640 * KiB)
    expect(tiny.pad).toBe(64 * KiB)
    expect(trace({ ...tiny.s, mode: 'Direct' }).objectSize).toBe(576 * KiB)
    expect(decodeAddress(tiny, tiny.shardSize)).toMatchObject({
      coord: { layer: 1, part: 0, slot: 0, head: 0, dim: 0 },
    })
  })
  it('exports the same synthetic bytes shown in the inspector at component and alignment edges', () => {
    for (const a of [
      trace(),
      trace({ order: 'HND', kind: 'fused', block: 16, tp: 4 }),
      trace({ model: 'dsa', block: 16, mode: 'Layerwise', part: 2 }),
    ]) {
      const raw = sampleFile(a)
      expect(raw.length).toBe(a.objectSize)
      for (const start of [0, a.fileOffset - 12, a.pageBytes - 32, a.objectSize - 128]) {
        expect(raw.slice(start, start + 128)).toEqual(sampleWindow(a, start, 128))
      }
    }
  })
  it('uses round-to-nearest-even BF16 and preserves signed zero', () => {
    expect(bf16Bits(1.5)).toBe(0x3fc0)
    expect(bf16Bits(1 + 1 / 256)).toBe(0x3f80)
    expect(bf16Bits(1 + 3 / 256)).toBe(0x3f82)
    expect(bf16Value(bf16Bits(-0))).toBe(-0)
    expect(bf16Value(bf16Bits(Infinity))).toBe(Infinity)
    expect(bf16Value(bf16Bits(NaN))).toBeNaN()
  })
  it('normalizes public URLs, but rejects inconsistent file sidecars instead of silently changing them', () => {
    const a = trace({
      model: 'q235',
      tp: 16,
      rank: 9,
      layer: 82,
      block: 32,
      mode: 'Layerwise',
      order: 'HND',
    })
    expect(parseSelection(traceHash('kv-17', a.s))).toEqual(a.s)
    expect(parseSelection('#kv-17?model=constructor&slot=-40&layer=30.4&tp=7')).toMatchObject({
      model: 'gqa',
      slot: 0,
      layer: 0,
      tp: 1,
    })
    const m = layoutManifest(a, sampleBits(a.s), 'synthetic')
    const read = (patch: object) => readManifest(JSON.stringify({ ...m, ...patch }))
    expect(read({})).toEqual(m)
    for (const patch of [
      { offset: m.offset + 2 },
      { endianness: 'big' },
      { selection: { ...a.s, layer: 100 } },
      { components: [...m.components].reverse() },
      { origin: 'elsewhere' },
    ]) {
      expect(() => read(patch)).toThrow()
    }
  })
})

describe('groups and cache contracts', () => {
  it('covers the 1.5 × boundary, interleaved grouping and page unification', () => {
    for (const c of anatomy.groups) expect(groupPlan(c.fa, c.sw).groups).toEqual(c.groups)
    expect(groupPlan(2, 3)).toMatchObject({
      missing: 1,
      width: 2,
      groups: [['F0', 'F1'], ['W0', 'W2'], ['W1']],
    })
    expect(alignSpec('attention', 64, 128, 128)).toEqual({ tokens: 256, unused: 0 })
    expect(alignSpec('attention', 96, 128, 128)).toEqual({ tokens: 128, unused: 32 * KiB })
    expect(alignSpec('mla', 96, 128, 128)).toBeNull()
    expect(alignSpec('mamba', 64, 128, 128)).toEqual({ tokens: 128, unused: 64 * KiB })
  })
  it('matches 144 HLA and FAWA replay results and the chain dependency radius', () => {
    expect(hybrid.cases).toHaveLength(144)
    for (const c of hybrid.cases) {
      expect(resume(c.missing, c.absent0, c.absent1)).toMatchObject({ hla: c.hla, fawa: c.fawa })
    }
    for (const c of hybrid.chains) {
      const orig = hybrid.chains.find((p) => p.mode === c.mode && p.rank === c.rank && p.edit < 0)!
      c.keys.forEach((key, i) => {
        expect(key).toMatch(/^[\da-f]{32}$/)
        expect(key === orig.keys[i]).toBe(c.edit < 0 || i < Math.floor(c.edit / 4))
      })
    }
  })
  it('separates TP replication, recurrent snapshots, missing indexers and whole-page storage', () => {
    const g = trace({ tp: 16, rank: 13 })
    expect([g.heads, g.replicas, g.globalHead]).toEqual([1, 2, 6])
    expect(g.entrySize).toBe(trace({ tp: 8 }).entrySize)
    expect(hybridCapacity('qwen', 'cuda', 1, 4, 0)).toMatchObject({ conv: 60 * KiB, recurrent: 3 * MiB })
    const ghost = ghostSlots(1, false, false)
    expect(ghost.span - ghost.copied).toBe(32 * KiB)
    expect(ghost.span).toBe(ghostSlots(1, true, false).span)
    expect(signature(2)).toMatchObject({ fa: 512 * KiB, wa: MiB })
    expect(signature(0).wa).toBe(0)
  })
  it('checks both page families against the Lite method across 96 settings and two planned allocations', () => {
    expect(capacity.rows).toHaveLength(96)
    for (const row of capacity.rows) {
      const g = hybridCapacity(
        row.key as 'glm' | 'qwen',
        row.device as 'cuda' | 'npu',
        row.tp,
        row.state === 'float32' ? 4 : 2,
        row.spec,
      )
      expect(g.total).toBe(row.size)
    }
    expect(hybridCapacity('glm', 'npu', 1, 4, 0)).toMatchObject({
      tokens: 4352,
      mainCount: 12,
      full: 11,
      entries: 1088,
      entryBytes: 256,
    })
    expect(capacity.planned).toEqual([6 * MiB, 4 * MiB])
  })
  it('copies the selected halves of two independent value and scale ranges', () => {
    for (const [i, { value, scale }] of packedFormats.entries()) {
      const first = packedTransfer(i, 0)
      const second = packedTransfer(i, 1)
      expect(first.segments).toEqual([32 * value, 32 * scale, 16 * value, 16 * scale])
      for (const [j, p] of first.rows.entries()) {
        const q = second.rows[j]
        expect(p.valueStart + p.values).toBe(q.valueStart)
        expect(q.valueStart + q.values).toBe(p.scaleStart)
        expect(p.scaleStart + p.scales).toBe(q.scaleStart)
        expect(q.scaleStart + q.scales).toBe(p.page)
        expect(q.stride - q.page).toBe(128)
      }
    }
  })
  it('keeps external match, loaded ranges and usable tokens distinct at an aligned boundary', () => {
    expect(boundary.cases).toHaveLength(135)
    const find = (n: number, mode: string) =>
      boundary.cases.find((c) => c.n === n && c.mode === mode && c.resident === 131072 && c.size === 128)
    expect(find(131072, 'direct')).toMatchObject({ raw: 128, credit: 127, blocks: 1 })
    expect(find(131073, 'direct')).toMatchObject({ raw: 0, credit: 0, blocks: 0 })
    expect(boundary.events.error).toMatchObject({
      finished: true,
      invalid: 512,
      cursor: 65536,
      success_bytes: 0,
    })
    expect(boundary.events.ok).toMatchObject({
      finished: true,
      invalid: 0,
      cursor: 131072,
      success_bytes: 8 * GiB,
    })
  })
})

describe('I/O and publication', () => {
  it('accounts for shared fills, empty batches and layers without inventing queue depth', () => {
    const direct = trace()
    expect(ioPlan(direct, baselineIO)).toMatchObject({
      descriptors: 64,
      n: 1,
      cold: 1,
      layerDepth: 1,
      physical: 16 * MiB,
    })
    const a = trace({ mode: 'Layerwise' })
    expect(ioPlan(a, baselineIO)).toMatchObject({
      descriptors: 64,
      n: 32,
      cold: 32,
      layerDepth: 1,
      physical: 16 * MiB,
    })
    expect(ioPlan(a, { ...baselineIO, objects: 4, ready: 50, joining: 50 })).toMatchObject({
      hot: 64,
      followers: 32,
      cold: 32,
      layerDepth: 1,
      wait: 64,
      devices: 64 * MiB,
    })
    expect(ioPlan(a, { ...baselineIO, ready: 100 })).toMatchObject({
      cold: 0,
      layerDepth: 0,
      rate: 0,
      idealMs: 0,
      effective: 0,
    })
  })
  it('changes the sign of the benefit at the serial break-even point, and charges failed transfers', () => {
    const a = trace()
    const calc = (us: number, fail = false) => directCost(a, 8, 'storage', fail, 12, us, 2)
    const slow = calc(12)
    expect(slow.read).toBe(128 * MiB)
    expect(slow.total).toBeGreaterThan(slow.cold)
    const fast = calc(20)
    expect(fast.total).toBeLessThan(fast.cold)
    const equal = calc(fast.threshold!)
    expect(equal.total).toBeCloseTo(equal.cold, 7)
    expect(calc(20, true)).toMatchObject({ hits: 1024, saved: 0, compute: 1025, success: 0 })
  })
  it('emits one planned row per shard and locates the first cold shard in submission order', () => {
    const a = trace({ mode: 'Layerwise' })
    const r = ioPlan(a, { ...baselineIO, objects: 2, ready: 10 })
    expect(r.firstCold).toMatchObject({ key: 1, shard: 0, offset: 0 })
    const rows = readPlanCsv(a, r)
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => line.split(','))
    expect(rows).toHaveLength(64)
    expect(rows[0].slice(0, 4)).toEqual(['0', '0', 'Layerwise', 'ready'])
    expect(rows[2].slice(0, 5)).toEqual(['0', '1', 'Layerwise', 'ready', '524288'])
    expect(rows.reduce((sum, row) => sum + Number(row.at(-1)), 0)).toBe(r.submitted)
  })
  it('counts backend attempts separately from accepted data reads and byte returns', () => {
    const a = trace()
    const run = (options: Partial<typeof baselineIO>) => ioPlan(a, { ...baselineIO, ...options })
    expect(run({ fault: 'again' })).toMatchObject({
      attempts: 2,
      accepted: 1,
      backendAttempts: 1,
      success: 1,
    })
    expect(run({ fault: 'notFound', retry: true })).toMatchObject({
      attempts: 0,
      accepted: 0,
      backendAttempts: 1,
      failed: true,
    })
    expect(run({ fault: 'short' })).toMatchObject({ failed: true, physical: 8 * MiB, effective: 0 })
    expect(run({ fault: 'short', retry: true })).toMatchObject({
      failed: false,
      attempts: 2,
      physical: 24 * MiB,
      effective: 16 * MiB,
    })
    expect(run({ fault: 'timeout', retry: true })).toMatchObject({
      failed: false,
      attempts: 1,
      backendAttempts: 2,
    })
  })
  it('does not commit on the last numbered shard, a stale inode or a path replacement', () => {
    for (const n of native.tracker) {
      expect(publication(n, 'lastFirst', 1, -1, false, false).visible).toBe(false)
      expect(publication(n, 'reverse', n, 0, true, false).visible).toBe(false)
      expect(publication(n, 'reverse', n, -1, false, true).visible).toBe(false)
      expect(publication(n, 'reverse', n, -1, false, false).visible).toBe(true)
    }
    expect(native.codec.map((c) => c.encoding)).toEqual(['FP8-like', 'Tunstall', 'FP8-like'])
    expect(native.codec[1].input[0]).toBe(0x3fc0)
    expect(native.codec[1].restored[0]).toBe(0x3fc3)
  })
  it('conserves service and compute time across 96 latency distributions', () => {
    for (const total of [50, 125, 250, 8000])
      for (const compute of [0.05, 0.08, 4.25, 12])
        for (const factor of [1, 2, 4, 6, 8, 12]) {
          const direct = scheduleIO(total, 32, compute, 1, 16, true)
          const slow = scheduleIO(total, 32, compute, factor, 16)
          const reads = slow.events.filter((e) => e.kind === 'read')
          expect(reads.reduce((acc, e) => acc + e.end - e.start, 0)).toBeCloseTo(total, 7)
          expect(slow.end).toBeCloseTo(32 * (submissionCost + compute) + slow.wait, 7)
          expect(direct.end - slow.end).toBeCloseTo(total - slow.wait - 31 * submissionCost, 7)
          const uses = slow.events.filter((e) => e.kind === 'compute')
          expect(uses.every((c, i) => reads[i].end <= c.start + 1e-7 && c.layer === i)).toBe(true)
        }
  })
})

it('every topic has resolvable source entries and an unambiguous number', () => {
  expect(topics.map((t) => t.id)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1))
  for (const t of topics) {
    expect(t.refs.length).toBeGreaterThan(0)
    for (const id of t.refs) expect(sources[id]?.[1]).toBeGreaterThan(0)
  }
})

it('keeps rank-local UCM counters separate and suppresses unsupported attributions', () => {
  const good = {
    cache_load_shards_total: 8,
    cache_load_wait_shards_total: 6,
    cache_load_backend_shards_total: 4,
    cache_load_success_shards_total: 2,
    cache_posix_load_success_shards_total: 6,
    cache_load_failed_shards_total: 0,
  }
  const ranks = parseCounters(
    JSON.stringify({ counters_by_rank: { 0: good, 1: { ...good, cache_load_failed_shards_total: 1 } } }),
  )
  expect(inspectCounters(ranks.get('0')!)).toMatchObject({ ready: 2, completed: 8, unowned: 2 })
  expect(inspectCounters(ranks.get('1')!).unowned).toBeUndefined()
  expect(inspectCounters({ ...good, cache_load_backend_shards_total: 7 }).invalid).toBe(true)
  expect(inspectCounters({ cache_load_shards_total: 8 }).ready).toBeUndefined()
  expect(() => parseCounters('{"cache_load_shards_total":-1}')).toThrow()
  expect(() => parseCounters('{"unrelated":1}')).toThrow()
})
