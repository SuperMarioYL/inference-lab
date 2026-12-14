import { useMemo, useState } from 'react'
import {
  address,
  initialSelection,
  normalizeSelection,
  profiles,
  pageCount,
  type Selection,
} from './address'
import { topicByRoute, topicRoute } from './catalog'
import { baselineIO, ioPlan, type IoSetup } from './io'
import type { Journey } from '../flow/useJourney'
import { standard, type Scenario } from '../flow/scenario'

// An inspector may change coordinates in place. A change to the writer's
// model, page packing or transfer mode is staged until the user forks B.
export function useAtlas(j: Journey) {
  const { info, trace: r } = j,
    c = r.scenario
  const route = j.view.study
  const topic = topicByRoute(route)
  const independent = !!topic && [3, 4, 5, 7, 10, 16, 18, 19, 20, 23, 26, 27].includes(topic.id)
  const [revision, bump] = useState(0)
  const [draft, change] = useState<{ s: Selection; rows: number; layers: number } | null>(null)
  const [ps, setPs] = useState<Record<string, number>>({ fa: c.fa, sw: c.sw })
  const [adjustments, setIo] = useState<Partial<IoSetup>>({})
  const supported = standard(c.model) && c.block >= 16
  const original = supported ? info.spec : initialSelection
  const s = draft?.s ?? original
  const a = useMemo(
    () => (draft ? address(s, draft.rows, draft.layers) : supported ? info.geometry! : address(s)),
    [s, info.geometry, supported, draft],
  )
  const hot = r.prefix.sources.filter((src) => src === 'DRAM').length
  const cold = r.prefix.sources.filter((src) => src === 'SSD').length
  const objects = Math.max(1, Math.min(16, hot + cold))
  const io: IoSetup = {
    ...baselineIO,
    objects,
    ready: Math.ceil((Math.min(objects, hot) * 100) / objects),
    bandwidth: c.bandwidth,
    ...adjustments,
  }
  const runs = ioPlan(a, io)
  function choose(next: Partial<Selection>, shape?: { deviceRows: number; layers: number }) {
    const changedModel = next.model !== undefined && next.model !== s.model
    const rows = shape?.deviceRows ?? (changedModel ? pageCount : a.rows)
    const selected = normalizeSelection({ ...s, ...next }, rows)
    const layers = shape?.layers ?? (changedModel ? profiles[selected.model].layers : a.profile.layers)
    selected.layer = Math.min(selected.layer, layers - 1)
    const structural =
      selected.model !== original.model ||
      selected.kind !== original.kind ||
      selected.block !== original.block ||
      selected.tp !== original.tp ||
      selected.order !== original.order ||
      selected.mode !== original.mode
    const assigned = j.event.state.pages.find((p) => p.id === selected.page && p.group === j.target.group)
    const token = (assigned?.block ?? info.block) * c.block + selected.slot
    if (
      supported &&
      !structural &&
      layers === r.plan.layersPerStage &&
      rows === r.plan.pages &&
      (selected.page === original.page || assigned) &&
      selected.layer < r.plan.layersPerStage &&
      token < r.input.length
    ) {
      j.select({
        token,
        part: selected.part,
        layer: info.stage * r.plan.layersPerStage + selected.layer,
        head: selected.head,
        dim: selected.dim,
        rank: info.stage * c.tp + selected.rank,
      })
      change(null)
    } else change({ s: selected, rows, layers })
  }
  function reset() {
    change(null)
    setIo({})
    setPs({ fa: c.fa, sw: c.sw })
    bump((v) => v + 1)
    if (topic?.id === 17) j.attach(null)
  }
  function changedConditions() {
    const patch: Partial<Scenario> = {}
    if (ps.fa !== c.fa || ps.sw !== c.sw) {
      patch.model = 'mixed'
      patch.fa = ps.fa
      patch.sw = ps.sw
      patch.strategy = 'Off'
    }
    if (
      draft &&
      (s.model !== original.model ||
        s.block !== original.block ||
        s.tp !== original.tp ||
        s.kind !== original.kind ||
        s.order !== original.order ||
        s.mode !== original.mode)
    ) {
      Object.assign(patch, {
        model: s.model,
        tp: s.tp,
        block: s.block,
        packing: s.kind,
        order: s.order,
        strategy: s.mode,
        deployment: s.tp > 1 && c.deployment === 'single' ? 'parallel' : c.deployment,
      })
    }
    if (adjustments.bandwidth !== undefined) patch.bandwidth = io.bandwidth
    if (adjustments.objects !== undefined || adjustments.ready !== undefined) {
      const n = Math.min(
        io.objects,
        Math.max(0, Math.floor(c.input.length / (patch.block ?? c.block)) - c.local),
      )
      patch.host = Math.floor((io.ready * n) / 100)
      patch.disk = n - patch.host
    }
    if (adjustments.fault !== undefined) {
      patch.fault =
        io.fault === 'notFound' ? 'missing' : io.fault === 'short' && !io.retry ? 'fail' : 'none'
    }
    return patch
  }
  const conditions = changedConditions()
  const canApply = (Object.keys(conditions) as (keyof Scenario)[]).some((k) => c[k] !== conditions[k])
  function apply() {
    if (canApply) j.compare(conditions)
  }
  function goto(id: number | string) {
    // The alignment counterexample opens its own explicitly selected sample.
    j.study(typeof id === 'number' ? topicRoute(id) : id)
  }
  return {
    a,
    s,
    choose,
    reset,
    revision,
    ps,
    io,
    runs,
    topic,
    independent,
    scenario: c,
    compare: j.compare,
    readWord: supported && !draft ? info.readWord : undefined,
    file: j.localFile,
    attach: j.attach,
    previewWord: j.previewWord,
    goto,
    tune: (patch: Partial<IoSetup>) => setIo((prev) => ({ ...prev, ...patch })),
    adjust: (key: string, n: number) => setPs((prev) => ({ ...prev, [key]: n })),
    apply,
    canApply,
    edited: !!draft || Object.keys(adjustments).length > 0 || ps.fa !== c.fa || ps.sw !== c.sw,
    reference: !supported,
  }
}
export type Studio = ReturnType<typeof useAtlas>
