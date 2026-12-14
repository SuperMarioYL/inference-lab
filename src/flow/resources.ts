import { seq } from '../atlas/address'
import type { Group, ModelPlan, Scenario } from './scenario'

export type Engine = 'M' | 'P' | 'D'
export type PageRef = {
  id: number
  generation: number
  pool: Engine
  group: number
  block: number
  owner: number
}
export type JobState = {
  id: number
  replica: number
  prompt: number
  target: number
  done: number
  generated: number
  used: number
  status: string
}
export type PoolChange = { granted: PageRef[]; retired: PageRef[]; evicted: number[]; fits: boolean }

export function pageKey(ref: PageRef, rank: number) {
  return `${ref.pool}/DP0/R${rank}/KV/P${ref.id}@${ref.generation}`
}
export function visibleTo(g: Group, position: number, query: number) {
  if (position > query || g.kind === 'Ring' || g.kind === 'State') return false
  return g.kind !== 'SWA' || position > query - g.window
}

/** Return the blocks the group needs to execute [processed,end). The last
 * query may not see all pages reserved for the whole chunk. */
function startBlock(group: Group, processed: number, block: number) {
  if (group.kind === 'SWA') return Math.max(0, Math.floor((processed + 1 - group.window) / block))
  if (group.kind === 'State' || group.kind === 'Ring') return Math.max(0, Math.ceil(processed / block) - 1)
  return 0
}

export function neighbors(c: Scenario): JobState[] {
  return c.peers.map(({ id, decoding, prompt, target }, i) => {
    return {
      id,
      replica: (i + 1) % c.dp,
      prompt,
      target,
      done: decoding ? prompt : 0,
      generated: decoding ? 1 : 0,
      used: 0,
      status: decoding ? 'Decode' : '等待',
    }
  })
}

// A logical allocation is mirrored on cooperating TP/PP ranks. Each device
// has a separate namespace. P0 is reserved as a null block in this fixture.
export class BlockPool {
  // The free queue begins with the fixture's page order, then [12, size).
  // Store only both ends and returned pages, even for million-page pools.
  private readonly first: number[]
  private readonly returned: number[] = []
  private head = 0
  private tail: number
  private readonly generation = new Map<number, number>()
  private live: PageRef[] = []
  constructor(
    readonly engine: Engine,
    readonly size: number,
    private readonly block: number,
    private readonly groups: Group[],
  ) {
    this.first = [3, 7, 2, 6, 11, 10, 1, 5, 4, 8, 9].filter((p) => p < size)
    this.tail = this.capacity
  }
  get occupied() {
    return this.live.length
  }
  get capacity() {
    return Math.max(0, this.size - 1)
  }
  pages(owner: number) {
    return this.live.filter((p) => p.owner === owner)
  }
  private take(owner: number, group: number, block: number, background = false) {
    let id: number
    if (this.head === this.tail || (background && this.returned.length)) {
      id = background ? this.returned.pop()! : this.returned.shift()!
    } else {
      const index = background ? --this.tail : this.head++
      id = this.first[index] ?? index + 1
    }
    const generation = (this.generation.get(id) ?? 0) + 1
    this.generation.set(id, generation)
    const ref = { id, generation, group, block, pool: this.engine, owner }
    this.live.push(ref)
    return ref
  }
  private releaseWhere(test: (p: PageRef) => boolean) {
    const retired = this.live.filter(test)
    this.live = this.live.filter((p) => !test(p))
    this.returned.push(...retired.map((p) => p.id))
    return retired
  }
  release(owner: number) {
    return this.releaseWhere((p) => p.owner === owner)
  }
  allocate(processed: number, end: number, jobs: JobState[]): PoolChange {
    const first = this.groups.map((g) => startBlock(g, processed, this.block))
    const retired = this.releaseWhere((p) => p.owner === 17 && p.block < first[p.group])
    const required: { group: number; block: number }[] = []
    const taken = new Set(this.pages(17).map((p) => p.group + '/' + p.block))
    for (const g of this.groups) {
      const n = Math.ceil(end / this.block)
      // State and ring are rolling checkpoints, not historic K/V rows.
      const start = g.kind === 'State' || g.kind === 'Ring' ? Math.max(0, n - 1) : first[g.id]
      for (let b = start; b < n; b++)
        if (!taken.has(g.id + '/' + b)) required.push({ group: g.id, block: b })
    }
    const evicted: number[] = []
    for (const other of jobs.slice().reverse()) {
      if (required.length <= this.capacity - this.occupied) break
      if (!other.replica && this.pages(other.id).length) {
        evicted.push(other.id)
        this.release(other.id)
        other.status = '被抢占'
        other.done = 0
        other.used = 0
      }
    }
    const fits = required.length <= this.capacity - this.occupied
    const granted = fits ? required.map((k) => this.take(17, k.group, k.block)) : []
    return { granted, retired, evicted, fits }
  }

  // Background traffic is independent. It uses real pages in the active
  // replica. Other DP replicas have their own budget and pool.
  admitJob(job: JobState, amount: number) {
    if (job.replica) return true
    const want = Math.ceil((job.done + amount) / this.block)
    const current = this.pages(job.id).length
    if (want - current > this.capacity - this.occupied) return false
    for (let i = current; i < want; i++) this.take(job.id, 0, i, true)
    return true
  }
}

export function advanceNeighbors(jobs: JobState[], c: Scenario, pool: BlockPool, remaining: number) {
  const budgets = seq(c.dp).map((i) => (i ? c.budget : remaining))
  for (const j of jobs) {
    j.used = 0
    if (j.status === '完成') continue
    const need = j.prompt + j.generated - j.done
    const amount = Math.min(need, c.chunk, budgets[j.replica])
    if (!amount || !pool.admitJob(j, amount)) {
      j.status = amount ? '等待空页' : '等待预算'
      continue
    }
    j.status = j.done >= j.prompt ? 'Decode' : 'Prefill'
    j.used = amount
    j.done += amount
    budgets[j.replica] -= amount
    if (j.done === j.prompt + j.generated) j.generated++
    if (j.generated >= j.target) {
      j.status = '完成'
      pool.release(j.id)
    }
  }
  return remaining - budgets[0]
}

export function describePool(plan: ModelPlan, c: Scenario) {
  const n = Math.ceil((c.input.length + c.output - 1) / c.block)
  return {
    needed: plan.groups.reduce(
      (sum, g) =>
        sum +
        (g.kind === 'FA'
          ? n
          : g.kind === 'SWA'
            ? Math.min(n, Math.ceil((g.window + c.chunk) / c.block) + 1)
            : Math.min(n, 2)),
      0,
    ),
    usable: Math.max(0, plan.pages - 1),
  }
}
