import { describe, it, expect } from 'vitest'
import { bf16Bits, bf16Value, sampleFile, seq } from '../src/atlas/address'
import { type RequestTrace, runScenario } from '../src/flow/trace'
import { inspectTarget, normalizeTarget } from '../src/flow/inspect'
import { configure, preset } from '../src/flow/scenario'
import { dot, norm } from '../src/sim/math'
import { activationWindow } from '../src/flow/numerics'
import { layerData, mathLesson, systemLesson } from '../src/debug/lesson'
import { cacheOrigin, nextRead, stepKey, walkSteps, walkTarget } from '../src/debug/steps'
import { objectHistory } from '../src/flow/lineage'
import { readRoute, routeHash } from '../src/flow/navigation'
import excerpts from '../src/debug/excerpts.json'
import { flowSteps, layerOf } from '../src/guide/flow'
import { selection } from '../src/world/selection'
import { chapters, guideParams, guideView, readPoint, repeatRuns, words } from '../src/guide/story'

const run = (id = 3) => runScenario(preset(id))
const keyStep = (r: RequestTrace, key: string) => walkSteps(r, walkTarget(r)).find((s) => s.op === key)!
const probe = { d: 64, part: 0, branch: 0, expert: 0 }

describe('request walkthrough', () => {
  it('opens on the new row, while legacy links still point at the cached row', () => {
    const { a, view } = readRoute('')
    expect(view).toMatchObject({ walk: 'entry', target: { token: 389 } })
    const s = keyStep(a, 'slot')
    const v = { ...view, step: s.event.id, walk: stepKey(s), target: { ...view.target, query: 389 } }
    const saved = readRoute(routeHash(a, undefined, 'A', v, false))
    expect(saved.view).toMatchObject({ walk: 'slot', step: s.event.id, target: v.target })
    expect(readRoute('#lab?case=3').view.target.token).toBe(133)
    expect(readRoute('#run?case=3&step=19&follow=8').view.follow).toBe(8)
  })
  it.each(seq(10).map((i) => i + 1))(
    'case %i has ordered, source-backed calculations with data and destinations',
    (id) => {
      const r = run(id),
        t = walkTarget(r)
      let before = 0
      const seen = new Set<string>()
      const steps = walkSteps(r, t)
      for (const step of steps) {
        expect(step.at).toBeGreaterThanOrEqual(before)
        expect(step.until).toBeGreaterThanOrEqual(step.at)
        expect(step.until).toBeLessThanOrEqual(step.event.end)
        before = step.until
        seen.add(step.op)
        const data = layerData(r, step, t, 0)
        const lesson = data ? mathLesson(r, step, t, data, probe) : systemLesson(r, step, t, probe)
        const { title, formula, summary, result, next, variables, sources } = lesson
        expect([title, formula, summary, result, next].every(Boolean), id + ' ' + step.op).toBe(true)
        expect(JSON.stringify({ formula, summary, result, next, variables })).not.toMatch(
          /NaN|undefined|null/,
        )
        for (const key of sources) expect(excerpts.snippets[key].lines.length).toBeGreaterThan(0)
      }
      // Check the full input, including the first and last slots of every block.
      // Sparse positions have candidate reads, irrespective of top-k selection.
      let created = 0
      for (let token = 0; token < r.input.length; token++) {
        const history = objectHistory(r, { ...t, token })
        const label = 'case ' + id + ' / #' + (token + 1)
        expect(history[0].event.kind, label).toBe('entry')
        expect(history.at(-1)?.event.kind, label).toBe('release')
        expect(
          history.some((stop) => stop.query !== undefined),
          label,
        ).toBe(true)
        expect(
          history.some((stop) => stop.title.startsWith('绑定到 P')),
          label,
        ).toBe(true)
        if (
          history.some(
            (stop) =>
              stop.query === token &&
              stop.event.work &&
              token >= stop.event.work[0] &&
              token < stop.event.work[1],
          )
        )
          created++
        else
          expect(
            history.some((stop) => stop.title === '位置可用'),
            label,
          ).toBe(true)
      }
      expect(created).toBe(r.recomputed)
      expect(steps.at(-1)?.op).toBe('release')
      expect(seen).toContain(
        ['save', 'lookup', 'slot', 'preempt', 'score', 'router', 'handoff', 'overlap', 'resume', 'draft'][
          id - 1
        ],
      )
      expect(seen).toContain('hidden')
      expect(seen).toContain('choose')
    },
  )
  it('round trips #390 through the exact word in the exported page, the next query and #514', () => {
    const r = run(),
      t = walkTarget(r)
    const write = keyStep(r, 'store')
    const cell = inspectTarget(r, write.event, t)
    expect(cell).toMatchObject({ block: 3, slot: 5, linearSlot: 773, usable: false, ref: { id: 6 } })
    const first = nextRead(r, write, t)!
    expect(first.query).toBe(390)
    const read = r.events.find((e) => e.work?.[1] === 514)!
    const sum = walkSteps(r, t).find((s) => s.op === 'sum' && s.query === 513)!
    expect(cacheOrigin(r, sum, t)).toMatchObject({ op: 'store', query: 389, event: { id: write.event.id } })
    expect(cacheOrigin(r, sum, { ...t, token: 133 })).toMatchObject({ op: 'receive' })
    const later = inspectTarget(r, read, t)
    expect(later.usable).toBe(true)
    const file = new DataView(sampleFile(cell.geometry!, cell.readWord).buffer)
    const row = r.model.row(t)
    const projection = r.model.projections(389, 16, 3)
    for (const d of [0, 1, 64, 127]) {
      const part = inspectTarget(r, write.event, { ...t, dim: d })
      expect(file.getUint16(part.fileOffset!, true)).toBe(bf16Bits(projection.kv[1].output[d]))
    }
    expect(bf16Value(later.bits!)).toBe(row.values[t.token])
    expect(row.contributions[t.token]).toBe(row.values[t.token] * row.weight)
    const key = inspectTarget(r, read, { ...t, part: 0 })
    expect(bf16Value(key.bits!)).toBe(row.kPrime[t.dim])
    const log = objectHistory(r, t)
    expect(log.some((s) => s.title === '提交保存 B3')).toBe(true)
    expect(log.at(-1)?.title).toBe('解除映射')
    expect(nextRead(r, stepsEnd(r), t)).toBeUndefined()
  })
  it('recomputes a logit from all heads, both residuals and the gate', () => {
    const r = run(),
      f = r.model.forward(513),
      expert = f.experts[0]
    const y = f.projection.weights.map((w, i) => dot(f.heads.flat(), w) + f.x[i])
    const z = norm(y)
    const u = expert.up.weights.map((row, i) => {
      const gate = dot(expert.gate.weights[i], z)
      return (dot(row, z) * gate) / (1 + Math.exp(-gate))
    })
    const hidden = expert.down.weights.map((row, i) => dot(row, u) + y[i])
    hidden.forEach((v, i) => expect(v).toBeCloseTo(f.hidden[i], 12))
    const distribution = r.readouts[0]
    const logits = distribution.projection.weights.map((row) => dot(row, norm(hidden)))
    expect(logits.indexOf(Math.max(...logits)) + 300).toBe(r.tokens[514])
    const old = activationWindow([r.tokens[513]], 16, r.model, 513, 3)
    expect(old.hidden[0]).toEqual(f.hidden)
    for (const id of [1, 2, 9]) expect(run(id).tokens).toEqual(r.tokens)
  })
  it('anchors the layerwise read after the last transfer needed by that layer', () => {
    const r = run(8),
      t = walkTarget(r)
    const forward = r.events.find((e) => e.work)!
    const first = objectHistory(r, t).find((s) => s.query !== undefined)!
    const tasks = forward.tasks.map((id) => r.tasks[id]).filter((x) => x.layer === 16)
    const compute = tasks.find((op) => op.kind === 'compute')!
    const sum = walkSteps(r, t).find((s) => s.op === 'sum' && s.query === 513)!
    expect(cacheOrigin(r, sum, t)).toMatchObject({ op: 'overlap' })
    expect(first.time).toBe(compute.start)
    expect(first.time).toBeGreaterThanOrEqual(
      Math.max(...tasks.filter((op) => op.kind === 'h2d').map((op) => op.end)),
    )
  })
  it('never follows invalid bytes into a recomputation or between page pools', () => {
    const r = run(9),
      t = walkTarget(r)
    expect(nextRead(r, keyStep(r, 'receive'), t)).toBeUndefined()
    const pd = run(7)
    expect(nextRead(pd, keyStep(pd, 'first'), walkTarget(pd))).toBeUndefined()
    const win = runScenario(configure(preset(5), { model: 'mixed' }))
    const sw = normalizeTarget(win, walkTarget(win), { group: 1, layer: 3 })
    const e = walkSteps(win, sw).find((s) => s.op === 'sum' && s.query === 513)!
    const d = layerData(win, e, sw, 0)!
    expect(d.used).toBe(false)
    expect(d.row.weight).toBe(0)
  })
  it('uses index scores before the compressed read and preserves only confirmed draft outputs', () => {
    const r = runScenario(configure(preset(10), { accept: 1 }))
    const t = walkTarget(r),
      row = r.model.row(t)
    const kept = seq(514)
      .sort((a, b) => row.indexScores[b] - row.indexScores[a])
      .slice(0, 257)
    expect(row.weights.filter((x) => x > 0)).toHaveLength(257)
    expect(kept.every((i) => row.weights[i] > 0)).toBe(true)
    const p = r.model.projections(389, 16, 0)
    expect(p.cache.parts.map((x) => x.length)).toEqual([512, 64, 128])
    expect(row.indexScores.every(Number.isFinite)).toBe(true)
    const projected = dot(row.qPrime.slice(0, 128), Array.from(p.cache.parts[2])) / Math.sqrt(128)
    expect(row.indexScores[t.token]).toBeCloseTo(projected, 12)
    expect(row.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(kept.some((i) => i >= 257)).toBe(true)
    expect(p.cache.key[128]).toBe(p.cache.parts[1][0])
    expect(r.events.find((e) => e.kind === 'draft')?.verification).toEqual({ proposed: 2, accepted: 1 })
  })
})
function stepsEnd(r: RequestTrace) {
  return walkSteps(r, walkTarget(r)).at(-1)!
}

describe('first request guide', () => {
  it('restores a valid guide step and keeps direct debugger and legacy routes separate', () => {
    expect(readRoute('').guide).toMatchObject({ chapter: 0, token: 389 })
    expect(readRoute('#guide?lesson=bad&word=4000&case=8').guide).toMatchObject({ chapter: 0, token: 389 })
    expect(readRoute('#debug?case=3').guide).toBeUndefined()
    expect(readRoute('', '/advanced.html').guide).toBeUndefined()
    const point = { chapter: chapters.length - 1, token: 388, edited: true }
    expect(readPoint(new URLSearchParams(guideParams(point)))).toEqual(point)
    const { view, a } = readRoute('#guide?lesson=sum&word=389')
    const detail = readRoute(routeHash(a, undefined, 'A', view, false) + '&lesson=sum&word=389')
    expect(detail.guide).toBeUndefined()
    expect(detail.returnTo).toMatchObject({ token: 388, chapter: 4 })
    expect(detail.view).toMatchObject({ walk: 'sum', target: { token: 388, query: 513 } })
  })

  it('follows the exact stored value and live page through the last prompt row for every offered word', () => {
    const r = run()
    for (const token of words) {
      const cursors = chapters.map((_, chapter) => guideView(r, { chapter, token }))
      const events = cursors.map((c) => r.events[c.step])
      expect(events.map((e) => e.kind)).toEqual([
        'entry',
        'lookup',
        'resume',
        'prefill',
        'prefill',
        'sample',
        'output',
        'release',
      ])
      expect(events[1].state.ready).toBe(128)
      expect(events[2].state.ready).toBe(384)
      const [write, read] = cursors.slice(3, 5)
      expect(write.target.query).toBe(token)
      expect(read.target.query).toBe(r.input.length - 1)
      const source = inspectTarget(r, events[3], write.target)
      const dest = inspectTarget(r, events[4], read.target)
      expect(dest.location).toEqual(source.location)
      expect(dest.usable).toBe(true)
      const t = read.target
      const row = r.model.row({ ...t, head: dest.globalHead })
      expect(row.values[token]).toBe(
        r.model.projections(token, t.layer, source.globalHead).cache.value[t.dim],
      )
      expect(row.weight).toBeGreaterThan(0)
      expect(row.result).toBeCloseTo(r.readouts[0].headValue, 9)
      expect(events[6].state.generated).toEqual(r.readouts.map((o) => o.id))
    }
  })

  it('edits one token against retained blocks without changing the original request', () => {
    const r = run()
    const { cold, warm, changed } = repeatRuns(r, 389)
    expect([cold, r, warm, changed].map((x) => x.recomputed)).toEqual([514, 130, 2, 130])
    expect(warm.input).toEqual(r.input)
    expect(changed.input.flatMap((id, i) => (r.input[i] !== id ? [i] : []))).toEqual([389])
    expect(changed.prefix.cut).toBe(384)
    expect(warm.readouts.map((x) => x.id)).toEqual(r.readouts.map((x) => x.id))
  })
})

describe('cross-layer guide narration', () => {
  const r = run()
  function stepsFor(chapter: number, token: number, edited = false) {
    const point = { chapter, token, edited }
    const view = guideView(r, point)
    return flowSteps(
      selection(r, r.events[view.step], view.target),
      point,
      chapter === 7 ? repeatRuns(r, token) : undefined,
    )
  }

  it('traces every selectable input through the same live address in both directions', () => {
    for (const token of words) {
      const write = stepsFor(3, token).find((s) => s.kind === 'data')!
      const read = stepsFor(4, token).find((s) => s.via === 'page')!
      expect([write.from, write.via, write.to]).toEqual(['layer', 'page', 'hbm'])
      expect([read.from, read.via, read.to]).toEqual(['hbm', 'page', 'layer'])
      expect(read.scene.info.location).toBeTruthy()
      expect(read.scene.info.location).toBe(write.scene.info.location)
      expect(read.scene.info.slot).toBe(write.scene.info.slot)
      expect(read.scene.readsHistory).toBe(true)
      expect(read.payload).toBe(write.payload)
      expect(read.scene.target.query).toBe(r.input.length - 1)
    }
  })

  it('uses the physical transfer order and includes no synthetic copy between abstract layers', () => {
    const all = chapters.flatMap((_, i) => stepsFor(i, 389))
    expect(new Set(all.flatMap((s) => [layerOf[s.from], layerOf[s.to]]))).toEqual(
      new Set(['model', 'data', 'hardware', 'execution']),
    )
    for (const beat of all) {
      expect(beat.seconds).toBeGreaterThan(0)
      expect(beat.from).not.toBe(beat.to)
      expect(beat.kind === 'copy').toBe(!!beat.task)
      expect(beat.text).not.toMatch(/undefined|NaN|null/)
      if (beat.kind === 'data') expect(beat.payload).toBeTruthy()
    }
    const copies = all.filter((s) => s.kind === 'copy')
    expect(copies.map((s) => [s.task?.block, s.from, s.to])).toEqual([
      [1, 'ram', 'hbm'],
      [2, 'drive', 'ram'],
      [2, 'ram', 'hbm'],
    ])
    for (const [i, beat] of copies.entries()) {
      expect(r.tasks[beat.task!.id]).toBe(beat.task)
      if (i) expect(copies[i - 1].task!.end).toBeLessThanOrEqual(beat.task!.start)
    }
    expect(stepsFor(2, 389).at(-1)).toMatchObject({ from: 'connector', to: 'scheduler', kind: 'control' })
  })

  it('follows each returned ID once and compares the correct cache snapshots', () => {
    const rounds = stepsFor(6, 389)
    expect(rounds.map((s) => s.payload)).toEqual(r.readouts.map((out) => 'ID ' + out.id))
    for (const [i, s] of rounds.entries()) {
      expect(s.scene.event.state.generated).toHaveLength(i + 1)
      expect(s.to).toBe(i === rounds.length - 1 ? 'generated' : 'runner')
    }
    expect(stepsFor(7, 389).map((s) => s.scene.trace.recomputed)).toEqual([514, 130, 2])
    expect(stepsFor(7, 389, true).map((s) => s.scene.trace.recomputed)).toEqual([130, 2, 130])
  })
})
