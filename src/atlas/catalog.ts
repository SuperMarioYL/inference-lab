import pins from './revisions.json'
import index from './topics.json'
import { initialSelection, normalizeSelection, type Selection } from './address'

export const sections = index.sections
export const topics = index.entries
export type Topic = (typeof topics)[number]
export const caseStudies = [
  { id: 'boundary', name: '块边界', title: '多输入一个 token，为什么少搬一整块？' },
  { id: 'rollback', name: '异步回滚', title: '接收已完成，为什么仍需重算？' },
  { id: 'critical', name: '关键路径', title: '总读取时间相同，前向为何更晚结束？' },
]
export const ucmRef = pins.ucm.version
export const vllmRef = pins.vllm.version
export type SourceLocation = [path: string, line: number, symbol: string]
export const sources: Record<string, SourceLocation> = Object.fromEntries(
  Object.entries(index.sources).map(([k, [path, line, symbol]]) => [
    k,
    [String(path), Number(line), String(symbol)] as SourceLocation,
  ]),
)
export function sourceRevision(path: string) {
  if (path.startsWith('vllm/')) return pins.vllm
  if (path.startsWith('vllm_ascend/')) return pins.ascend
  return pins.ucm
}
export function refUrl(path: string, line?: number) {
  const { repo, version } = sourceRevision(path)
  return 'https://github.com/' + repo + '/blob/' + version + '/' + path + (line ? '#L' + line : '')
}

export function matchesQuery(term: string, content: string) {
  const norm = (text: string) => text.toLowerCase().replace(/[\s/_-]/g, '')
  return norm(content).includes(norm(term))
}

export const topicRoute = (n: number) => 'kv-' + String(n).padStart(2, '0')
export const topicByRoute = (route: string) => topics.find((t) => topicRoute(t.id) === route)

export function parseSelection(fragment: string) {
  const params = new URLSearchParams(fragment.split('?')[1])
  const settings = { ...initialSelection }
  for (const k of Object.keys(settings) as (keyof Selection)[]) {
    const value = params.get(k)
    if (value !== null)
      Object.assign(settings, { [k]: typeof settings[k] === 'number' ? Number(value) : value })
  }
  return normalizeSelection(settings)
}
export function traceHash(route: string, s: Selection) {
  const params = new URLSearchParams()
  for (const k of Object.keys(s) as (keyof Selection)[]) {
    if (s[k] !== initialSelection[k]) params.set(k, String(s[k]))
  }
  return '#' + route + (params.size ? '?' + params : '')
}
