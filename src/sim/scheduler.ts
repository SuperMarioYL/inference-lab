export type Job = { id: number; input: number; output: number }
export const defaultJobs: Job[] = [18, 12, 8, 16, 10].map((input, i) => ({
  id: i + 1,
  input,
  output: 4 + (i % 3),
}))
export type QueueOptions = { budget: number; pages: number; chunk: number; async: boolean }
export const defaults: QueueOptions = { budget: 8, pages: 16, chunk: 6, async: true }
/** FCFS teaching model. Running jobs consume 1 decode slot at a time. A shortage preempts the tail.
 * Only the focused job uses the trace's prefix; other prompts are independent. */
export function schedule(
  jobs: Job[],
  o: QueueOptions,
  size: number,
  focus: number,
  local: number,
  external: number,
  waitRounds: number,
) {
  const states = jobs.map((j) => ({
    ...j,
    done: 0,
    generated: 0,
    started: false,
    finished: false,
    skip: j.id === focus ? local + external : 0,
  }))
  const frames = []
  for (let tick = 0; tick < 300 && states.some((j) => !j.finished); tick++) {
    let left = o.budget
    const slots = (n: number) => Math.ceil(n / size)
    const occupied = () => states.reduce((s, j) => s + (j.started && !j.finished ? slots(j.done) : 0), 0)
    const suspended = new Set<number>()
    const frame = states.map((j) => ({
      id: j.id,
      amount: 0,
      state: j.finished ? '结束' : '等待',
      done: j.done,
      generated: j.generated,
    }))
    for (const job of [...states].sort((a, b) => Number(b.started) - Number(a.started))) {
      const cell = frame.find((f) => f.id === job.id)!
      if (job.finished || suspended.has(job.id)) continue
      if (slots(job.input + job.output - 1) > o.pages) {
        cell.state = '容量不足'
        continue
      }
      if (job.id === focus && tick < waitRounds) {
        cell.state = '等待 KV'
        continue
      }
      if (!left) continue
      const start = job.started ? job.done : job.skip
      const need = job.input + job.generated - start
      if (need <= 0) continue
      const amount = Math.min(left, o.chunk || need, need)
      if (!o.chunk && need > left) {
        cell.state = '预算不足'
        continue
      }
      const extra = slots(start + amount) - (job.started ? slots(start) : 0)
      while (job.started && occupied() + extra > o.pages) {
        const tail = states.findLast((j) => j.started && !j.finished)
        if (!tail) break
        suspended.add(tail.id)
        tail.started = false
        tail.done = 0
        const v = frame.find((f) => f.id === tail.id)!
        v.state = '被抢占'
        v.done = 0
        v.amount = 0
      }
      if (suspended.size && (!job.started || suspended.has(job.id))) continue
      if (occupied() + extra > o.pages) {
        cell.state = '等待空页'
        continue
      }
      cell.state = start >= job.input ? 'Decode' : 'Prefill'
      left -= amount
      cell.amount = amount
      job.started = true
      job.done = cell.done = start + amount
      if (amount === need) {
        job.generated++
        cell.generated = job.generated
        if (job.generated === job.output) job.finished = true
      }
    }
    frames.push({
      tick,
      frame,
      used: o.budget - left,
      occupied: occupied(),
      submit: tick * (o.async ? 1 : 1.3),
    })
    if (tick >= waitRounds && left === o.budget && !suspended.size) break
  }
  return frames
}
export type Frame = ReturnType<typeof schedule>[number]

/** Release / reacquire the same block. Only pages with no references can be replaced. */
export function pageHistory(capacity: number, pattern: number[]) {
  const frames: { ids: number[]; evicted: number | null; hit: boolean }[] = []
  let ids: number[] = []
  for (const id of pattern) {
    const hit = ids.includes(id)
    ids = ids.filter((n) => n !== id)
    ids.push(id)
    const evicted = ids.length > capacity ? ids.shift()! : null
    frames.push({ ids: [...ids], evicted, hit })
  }
  return frames
}
