import { describe, expect, it } from 'vitest'
import { initial, simulate, inspect, replay, pipeline, range } from '../src/sim/cache'
import { online } from '../src/sim/math'
import {activationWindow as head} from '../src/flow/numerics'
import { schedule, defaultJobs, defaults, pageHistory } from '../src/sim/scheduler'
import { experiment, metrics, cluster } from '../src/sim/experiments'
import { catalog, chapters } from '../src/lessons'
import katex from 'katex'

const base = simulate(initial)
describe('Direct · single KV group', () => {
  it('locates input 6 and loads only the two extra pages', () => {
    expect(base).toMatchObject({ local: 4, external: 8, compute: 6, loadIds: [7, 2], saveIds: [3] })
    expect(base.blocks[1]).toMatchObject({ page: 7, start: 4, end: 8 })
    expect(base.blocks.at(-1)!.full).toBe(false)
    expect(inspect(base, initial, 1, 0, 0, 0).assigned).toBe(false)
    expect(inspect(base, initial, 1, 2, 0.9, 0).ready).toBe(false)
    expect(inspect(base, initial, 1, 3, 0, 0).ready).toBe(true)
    expect(inspect(base, initial, 3, 4, 0, 0).stored).toBe(false)
    expect(inspect(base, initial, 3, 5, 0, 0).stored).toBe(true)
  })
  it('edits the second block and invalidates all subsequent keys', () => {
    const edited = simulate({ ...initial, edits: [5] })
    expect(edited.blocks.map((b, i) => b.key === base.blocks[i].key)).toEqual([
      true,
      false,
      false,
      false,
      true,
    ])
    expect(edited.compute).toBe(14)
  })
  it('does not jump a missing block or rank', () => {
    for (const patch of [{ missing: 1 }, { rankMiss: true }, { ucm: false }])
      expect(simulate({ ...initial, ...patch })).toMatchObject({ external: 0, compute: 14 })
    expect(simulate({ ...initial, local: false })).toMatchObject({ local: 0, external: 12 })
  })
  it('tracks successful writes separately from releases and does not save a partial page', () => {
    const stored = replay(initial, base)
    expect(simulate({ ...stored, local: false })).toMatchObject({ external: 16, compute: 2 })
    expect(simulate({ ...stored, length: 16, local: false })).toMatchObject({
      matched: 16,
      external: 15,
      compute: 1,
    })
    expect(simulate({ ...stored, length: 16, local: false, layerwise: true })).toMatchObject({
      matched: 16,
      external: 14,
      compute: 2,
    })
    expect(simulate({ ...stored, length: 17, local: false })).toMatchObject({
      matched: 16,
      external: 16,
      compute: 1,
    })
  })
  it('failed receives return invalid pages, no reusable credit', () => {
    const fail = { ...initial, fail: true }
    const r = simulate(fail)
    expect(r).toMatchObject({ matched: 8, external: 0, compute: 14 })
    expect(inspect(r, fail, 1, 3, 0, 0).ready).toBe(false)
  })
  it('maintains work conservation when block granularity changes', () => {
    for (const size of [2, 4, 8])
      for (const length of range(25).map((i) => 8 + i)) {
        const r = simulate({ ...initial, size, length })
        expect(r.local + r.external + r.compute).toBe(length)
        expect(new Set(r.blocks.map((b) => b.page)).size).toBe(r.blocks.length)
        expect(r.compute).toBeGreaterThan(0)
      }
  })
})
it('overlaps only the next layer and measures exposed wait', () => {
  const r = simulate({ ...initial, layerwise: true })
  expect(r.timing.end).toBeLessThan(base.timing.end)
  for (const s of r.timing.spans.filter((s) => s.kind === 'compute')) {
    const load = r.timing.spans.find((l) => l.kind === 'load' && l.layer === s.layer)!
    expect(load.end).toBeLessThanOrEqual(s.start)
  }
  expect(pipeline({ ...initial, bandwidth: 0.1 }, base.bytes, 0, 6).end).toBeGreaterThan(
    14 * initial.compute,
  )
})
it('supports FCFS chunking, pending remote jobs and preemption', () => {
  const frames = schedule(defaultJobs, { ...defaults, pages: 6, chunk: 3 }, 4, 1, 4, 8, 2)
  expect(frames[0].frame[0].state).toBe('等待 KV')
  expect(frames[0].frame[1].amount).toBeGreaterThan(0)
  expect(frames.some((f) => f.frame.some((r) => r.state === '被抢占'))).toBe(true)
  expect(frames.every((f) => f.occupied <= 6 && f.used <= 8)).toBe(true)
  expect(frames.at(-1)!.frame.map((r) => r.generated)).toEqual(defaultJobs.map((j) => j.output))
  expect(pageHistory(2, [1, 2, 1, 3]).at(-1)).toMatchObject({ evicted: 2, ids: [1, 3] })
})
it('never changes earlier hidden states and recovers exact softmax from tiles', () => {
  const a = head(base.tokens, 4)
  const b = head(simulate({ ...initial, edits: [5] }).tokens, 4)
  expect(a.k.slice(0, 5)).toEqual(b.k.slice(0, 5))
  expect(a.k[6]).toEqual(b.k[6])
  expect(a.hidden[6]).not.toEqual(b.hidden[6])
  a.weights.forEach((w, i) => {
    expect(w.reduce((x, y) => x + y)).toBeCloseTo(1)
    expect(w.slice(i + 1).every((x) => x === 0)).toBe(true)
    expect(
      online(
        a.scores[i],
        a.v.map((v) => v[0]),
        3,
      ).at(-1)!.output,
    ).toBeCloseTo(a.attention[i][0])
  })
})
it('evaluates every catalog entry and its formula', () => {
  expect(new Set(catalog.map((l) => l.id)).size).toBe(catalog.length)
  expect(new Set(catalog.map((l) => l.chapter)).size).toBe(chapters.length)
  const h = head(base.tokens, 2)
  for (const t of catalog) {
    const e = experiment(t, {}, base, h, 5, 2)
    if (['tensor', 'arch', 'policy', 'opt', 'sparse'].includes(t.kind)) {
      expect(e.result, t.id).toBeTruthy()
      expect(e.series.flatMap((s) => s.values).every(Number.isFinite)).toBe(true)
      expect(e.controls.length, t.id).toBeGreaterThan(0)
    }
    if (e.formula) katex.renderToString(e.formula, { output: 'mathml' })
    if (t.kind === 'cluster') expect(cluster(t.id, {}, base).nodes.length).toBeGreaterThan(1)
  }
  expect(metrics(base, {}).goodput).toBeGreaterThanOrEqual(0)
})
