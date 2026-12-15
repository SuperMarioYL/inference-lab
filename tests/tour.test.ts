import { describe, it, expect } from 'vitest'
import { runScenario, type RequestTrace } from '../src/flow/trace'
import { initialTarget, normalizeTarget } from '../src/flow/inspect'
import { preset, configure, cases } from '../src/flow/scenario'
import { buildTour, sampleTour, secondFor } from '../src/flow/tour'
import { blockStatus, consumerOfPage, selection, transferAt } from '../src/world/selection'
import { readRoute, routeHash } from '../src/flow/navigation'

function tourOf(r: RequestTrace) {
  const t = initialTarget(r)
  return buildTour(r, t.token, t.rank)
}
function traceOf(n: number) {
  return runScenario(preset(n))
}

describe('Four synchronized layers', () => {
  it('walks the ten real timelines monotonically through disposal, including simultaneous tasks', () => {
    const signature = new Set()
    for (const id of cases.keys()) {
      const trace = traceOf(id + 1),
        plan = tourOf(trace)
      expect(plan.duration).toBeGreaterThanOrEqual(120)
      expect(plan.duration).toBeLessThanOrEqual(180)
      expect(plan.stops[0].event.kind).toBe('entry')
      expect(plan.stops.at(-1)!.event.kind).toBe('release')
      signature.add(plan.stops.map((stop) => stop.kind + stop.lens).join('/'))
      let prior = 0
      for (let k = 0; k < plan.stops.length; k++) {
        const cue = plan.stops[k]
        const sample = sampleTour(plan, cue.at, trace)
        expect(sample.index).toBe(k)
        expect(sample.event).toBe(cue.event)
        expect(sample.fraction).toBeCloseTo(cue.fraction)
        const tail = plan.stops[k + 1]?.at ?? plan.duration
        for (const u of [0, 0.25, 0.5, 0.99]) {
          const { event: e, fraction } = sampleTour(plan, cue.at + (tail - cue.at) * u, trace)
          const at = e.at + fraction * (e.end - e.at)
          expect(at).toBeGreaterThanOrEqual(prior - 1e-8)
          prior = at
        }
        if (cue.task !== undefined) expect(cue.event.tasks).toContain(cue.task)
      }
      const end = sampleTour(plan, plan.duration, trace)
      expect(end.event.state.generated.length).toBe(4)
      expect(end.event.state.pages).toEqual([])
    }
    expect(signature.size).toBe(10)
  })

  it('keeps the transport, committed prefix and Q514 reader distinct for the same P7', () => {
    const r = traceOf(3),
      t = initialTarget(r),
      plan = tourOf(r)
    const a = plan.stops.find((s) => s.kind === 'arrival')!
    const instant = sampleTour(plan, a.at, r)
    const e = instant.event,
      now = e.at + (e.end - e.at) * instant.fraction
    const view = selection(r, e, t)
    expect(view.info.location).toBe('M/DP0/R0/KV/P7@1')
    expect(view.info.linearSlot).toBe(901)
    expect(view.info.usable).toBe(false)
    expect(blockStatus(view, now)).toBe('已拷入，待回执')
    expect(transferAt(view, now)).toMatchObject({ block: 2, kind: 'read' })
    expect(e.state).toMatchObject({ accounted: 384, ready: 128 })
    const read = consumerOfPage(view)!
    const selected = selection(r, read, t)
    expect(selected.info.location).toBe(view.info.location)
    expect(selected.row!.weight).toBeCloseTo(0.0004593581, 8)
    expect(selected.row!.contributions[133]).toBeCloseTo(-0.000113942, 8)
    expect(selected.row!.values[133]).toBe(-0.248046875)
    expect(selection(r, read, { ...t, query: 512 }).row!.weight).toBeCloseTo(0.0014179, 7)
    expect(secondFor(plan, e.id, instant.fraction)).toBeCloseTo(a.at)
    const viewB = selection(r, e, { ...t, token: 261 })
    expect(blockStatus(viewB, now)).not.toBe(blockStatus(view, now))
    const serialized = routeHash(
      r,
      undefined,
      'A',
      {
        step: e.id,
        fraction: instant.fraction,
        focus: e.focus,
        study: '',
        target: t,
        tour: { seconds: a.at, practice: true },
      },
      false,
    )
    const loaded = readRoute(serialized)
    expect(loaded.view.tour).toEqual({ seconds: a.at, practice: true })
    expect(loaded.view.fraction).toBe(instant.fraction)
    expect(loaded.view.target).toEqual(t)
  })
  it('round-trips a mid-read bookmark and intermediate events in a condensed long run', () => {
    const r = traceOf(3),
      plan = tourOf(r)
    const wait = r.events.find((e) => e.kind === 'wait')!
    const seconds = secondFor(plan, wait.id, 0.63)
    expect(sampleTour(plan, seconds, r).fraction).toBeCloseTo(0.63, 7)
    const long = runScenario(configure(preset(1), { chunk: 8 }))
    const montage = tourOf(long)
    expect(montage.stops.length).toBeLessThan(long.events.length)
    for (const event of long.events.slice(1, -1)) {
      const position = secondFor(montage, event.id, 0.35)
      const actual = sampleTour(montage, position, long)
      expect(actual.event.id).toBe(event.id)
      expect(actual.fraction).toBeCloseTo(0.35, 7)
    }
  })

  it('rejects a stale identity, a failed load and an unbound sliding-window page', () => {
    const r = traceOf(3),
      t = initialTarget(r)
    const wait = r.events.find((e) => e.kind === 'wait')!
    const mismatch = {
      ...wait,
      state: { ...wait.state, pages: wait.state.pages.map((p) => ({ ...p, generation: p.generation + 1 })) },
    }
    expect(consumerOfPage(selection(r, mismatch, t))).toBeUndefined()
    const failed = traceOf(9)
    for (const event of failed.events.filter((e) => e.kind === 'wait' || e.kind === 'receive')) {
      expect(consumerOfPage(selection(failed, event, t))).toBeUndefined()
    }
    const mixed = runScenario(configure(preset(5), { model: 'mixed' }))
    const last = mixed.events.find((e) => e.work?.[1] === 514)!
    const sw = selection(mixed, last, normalizeTarget(mixed, t, { group: 1, layer: 4 }))
    expect(sw.info.visible).toBe(false)
    expect(sw.readsHistory).toBe(false)
    expect(sw.row).toBeNull()
    expect(consumerOfPage(sw)).toBeUndefined()
  })
  it('compiles new actions for the changed trace instead of playing preset transfers', () => {
    const baseline = preset(3)
    for (const scenario of [
      configure(baseline, { strategy: 'Off' }),
      configure(baseline, { edits: [133] }),
    ]) {
      const r = runScenario(scenario)
      expect(tourOf(r).stops.map((s) => s.kind)).not.toContain('copy')
      expect(r.tasks.some((t) => t.kind === 'h2d')).toBe(false)
      expect(r.recomputed).toBe(386)
    }
    const rejection = runScenario(configure(baseline, { fault: 'abort' }))
    const plan = tourOf(rejection)
    expect(plan.stops.some((k) => k.kind === 'weight' || k.kind === 'decode')).toBe(false)
    expect(plan.stops.at(-1)!.event).toBe(rejection.events.at(-1))
    const multi = traceOf(6)
    expect(multi.tasks.filter((t) => t.collective).map((t) => t.collective)).toContain('EP')
    const shared = runScenario(configure(preset(7), { handoff: 'shared' }))
    expect(shared.tasks.some((t) => t.kind === 'send')).toBe(false)
    // Only two prompt rows remain. Prefill finishes L0 before the
    // first L1 I/O starts, even with a Layerwise connector.
    const long = runScenario(
      configure(preset(8), {
        deployment: 'cluster',
        model: 'q235',
        tp: 8,
        block: 16,
        input: Array.from({ length: 4096 }, (_, i) => i + 1),
        local: 1,
        host: 0,
        disk: 255,
      }),
    )
    const t0 = long.tasks.find((op) => op.kind === 'compute' && op.layer === 0)!
    const t1 = long.tasks.find((op) => op.kind === 'read' && op.layer === 1)!
    expect(t0.end).toBeLessThan(t1.start)
    expect(tourOf(long).stops.some((op) => op.kind === 'overlap')).toBe(false)
    const layered = traceOf(8)
    const overlap = tourOf(layered).stops.find((t) => t.kind === 'overlap')!
    expect(layered.tasks[overlap.task!].kind).toBe('compute')
    const e = overlap.event,
      time = e.at + overlap.fraction * (e.end - e.at)
    expect(
      layered.tasks.some((o) => o.kind === 'h2d' && o.layer === 1 && o.start <= time && time < o.end),
    ).toBe(true)
    expect(
      layered.tasks.some((o) => o.kind === 'compute' && o.layer === 0 && o.start <= time && time < o.end),
    ).toBe(true)
  })
})
