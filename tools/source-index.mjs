// Index the same event bindings that drive the application.
import { createServer } from 'vite'
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error',
})
try {
  const { catalog } = await server.ssrLoadModule('/src/lessons.ts')
  const { topics, caseStudies, refUrl, sourceRevision, sources } =
    await server.ssrLoadModule('/src/atlas/catalog.ts')
  const { cases, preset } = await server.ssrLoadModule('/src/flow/scenario.ts')
  const { phases, runScenario, focusNames, eventQuery } = await server.ssrLoadModule('/src/flow/trace.ts')
  const { studies, stageFor, eventSources } = await server.ssrLoadModule('/src/flow/studies.ts')
  const { initialTarget, inspectTarget } = await server.ssrLoadModule('/src/flow/inspect.ts')
  const { positionStatus, blockTransfers } = await server.ssrLoadModule('/src/flow/access.ts')
  const { objectHistory } = await server.ssrLoadModule('/src/flow/lineage.ts')
  const { walkSteps, walkTarget, stepKey, stepTitle } = await server.ssrLoadModule('/src/debug/steps.ts')
  const { initialProbe, layerData, mathLesson, systemLesson } =
    await server.ssrLoadModule('/src/debug/lesson.ts')
  const {
    default: { snippets },
  } = await server.ssrLoadModule('/src/debug/excerpts.json')
  const [ucm, vllm, ascend] = process.argv.slice(2)
  const files = new Map()
  function verify(path, symbol, line) {
    if (!ucm) return
    const { repo, version } = sourceRevision(path)
    const checkout = repo === 'vllm-project/vllm' ? vllm : repo === 'vllm-project/vllm-ascend' ? ascend : ucm
    if (!checkout) throw Error('Pass three local checkouts in order UCM vLLM vLLM-Ascend')
    if (!files.has(path))
      files.set(
        path,
        execFileSync('git', ['-C', checkout, 'show', version + ':' + path], {
          encoding: 'utf8',
          maxBuffer: 4e6,
        }),
      )
    const text = files.get(path)
    if (!symbol.split('.').every((s) => text.includes(s)) || line > text.split('\n').length)
      throw Error('Missing source location ' + path + ' ' + symbol)
  }
  for (const [path, line, symbol] of Object.values(sources)) verify(path, symbol, line)
  const trace = runScenario(preset(3))
  const watched = walkTarget(trace)
  const walk = walkSteps(trace, watched)
  const timeline = walk.filter(
    (step) =>
      !step.brief &&
      (step.query === undefined || step.query === watched.token || step.query === trace.input.length - 1),
  )
  const walkthrough = timeline.map((step) => {
    const target = { ...watched, query: step.query ?? watched.query }
    const data = layerData(trace, step, target, 0)
    const probe = initialProbe(trace, step, target)
    const lesson = data
      ? mathLesson(trace, step, target, data, probe)
      : systemLesson(trace, step, target, probe)
    const link = new URLSearchParams({
      case: 3,
      step: step.event.id,
      op: stepKey(step),
      token: target.token,
      query: target.query,
    })
    const sources = lesson.sources.map((id) => {
      const { path, symbol, first, last } = snippets[id]
      return '[`' + symbol + '`](' + refUrl(path, first) + '-L' + last + ')'
    })
    return (
      '| [' +
      stepTitle(step) +
      '](https://inference-lab.lei6393.com/#debug?' +
      link +
      ') | ' +
      lesson.result +
      ' | ' +
      lesson.next +
      ' | ' +
      sources.join('、') +
      ' |'
    )
  })
  const output = [
    '# vLLM × UCM 实验与源码索引',
    '',
    '点题名可以定位到对应的实验步骤。若阅读器拦截 HTML，请直接打开 `dist/inference-lab.html`，在「原理索引」搜索标题、编号或函数名。仓库链接固定到对应提交，访问 GitHub 需要联网。',
    '',
    ...['vllm/', 'ucm/', 'vllm_ascend/'].map((prefix) => {
      const { repo, version } = sourceRevision(prefix)
      return '- [' + repo + '](https://github.com/' + repo + '/tree/' + version + ')　`' + version + '`'
    }),
    '',
    '## 跟随第 390 个位置',
    '',
    '同一次计算在多个页面使用相同的缓存值。点击操作名进入该步，点「看代码」查阅离线节选。上游函数用于对照实现，表内数字来自单层教学算例。',
    '',
    '| 操作 | 计算结果 | 下一步谁用 | 对应源码 |',
    '| --- | --- | --- | --- |',
    ...walkthrough,
    '',
    '## 离线代码节选',
    '',
    ...Object.values(snippets).map(({ path, symbol, first, last, lines }) => {
      verify(path, symbol, first)
      if (
        ucm &&
        files
          .get(path)
          .split('\n')
          .slice(first - 1, last)
          .join('\n') !== lines.join('\n')
      )
        throw Error('Changed code excerpt ' + path + ' at ' + first)
      return (
        '- [`' +
        symbol +
        '`](' +
        refUrl(path, first) +
        '-L' +
        last +
        ')　' +
        path +
        ' · L' +
        first +
        '–' +
        last
      )
    }),
    '',
    '## 选择场景',
    '',
    ...cases.map(
      (c, i) =>
        '- [' +
        String(i + 1).padStart(2, '0') +
        ' ' +
        c.name +
        '](https://inference-lab.lei6393.com/#debug?case=' +
        (i + 1) +
        ')　' +
        c.desc,
    ),
    '',
    '## R17 · 混合命中',
    '',
    '以下编号与工程视图的事件选择器一致，从第 02 步请求进入开始。下表给出默认条件下的确定性轨迹。其他配置的事件数和顺序可能不同。',
    '',
    '| 事件 | 主体与镜头 | 第 134 个位置在事件入口的状态 | 主要状态变化或后果 |',
    '| --- | --- | --- | --- |',
  ]
  function location([path, line, symbol]) {
    return '[`' + symbol + '`](' + refUrl(path, line) + ')　' + path + (line ? ' · L' + line : '')
  }
  const allEvents = cases.flatMap((_, i) =>
    runScenario(preset(i + 1)).events.map((e) => ({ ...e, scenario: preset(i + 1) })),
  )
  const pin = initialTarget(trace)
  for (const e of trace.events) {
    const selected = { ...pin, query: eventQuery(trace, e) }
    const info = inspectTarget(trace, e, selected)
    const status = positionStatus(trace, e, selected, info, blockTransfers(trace, e, selected), e.at)
    output.push(
      `| [${String(e.id + 1).padStart(2, '0')} ${e.title}](https://inference-lab.lei6393.com/#run?case=3&step=${e.id}) | ${e.actor} · ${focusNames[e.focus]} | ${status} | ${e.effect} |`,
    )
  }
  output.push(
    '',
    '## 第 134 个位置的生命周期',
    '',
    '点击时刻直接回到该任务。时间为模拟值。传输条目使用该段任务的中点，其他条目使用状态发生的时刻。',
    '',
    '| 模拟时刻 | 关联步骤 | 观察要点 |',
    '| --- | --- | --- |',
  )
  for (const stop of objectHistory(trace, pin)) {
    const task = trace.tasks[stop.task]
    const at = task ? (task.start + task.end) / 2 : stop.time
    const fraction = (at - stop.event.at) / (stop.event.end - stop.event.at)
    const route = new URLSearchParams({
      case: '3',
      step: String(stop.event.id),
      view: stop.focus,
      token: String(pin.token),
    })
    if (stop.query !== undefined) route.set('query', String(stop.query))
    if (fraction > 0) route.set('progress', String(fraction))
    output.push(
      `| [${at.toFixed(3)} ms](https://inference-lab.lei6393.com/#run?${route}) | ${stop.title} | ${stop.detail} |`,
    )
  }
  for (const [i, name] of phases.entries()) {
    output.push('', '## ' + String(i).padStart(2, '0') + ' ' + name, '', '### 关键调用', '')
    const ids = new Set(
      allEvents.filter((e) => e.phase === i).flatMap((e) => eventSources(e.kind, e.scenario)),
    )
    if (i === 5) ids.add('sharedHandoff')
    for (const key of ids) output.push('- ' + location(sources[key]))
    output.push('')
    for (const study of studies.filter((s) => stageFor(s) === i)) {
      const data = topics.find((t) => 'kv-' + String(t.id).padStart(2, '0') === study.id)
      const item = catalog.find((t) => t.id === study.id)
      const refs = data?.refs.map((key) => sources[key]) ?? []
      if (item) {
        const [path, symbol] = item.src.split('#')
        verify(path, symbol)
        refs.push([path, null, symbol])
      }
      if (!refs.length) {
        const keys = {
          critical: ['duration', 'layer', 'stats'],
          rollback: ['invalid', 'load', 'resume'],
          boundary: ['full', 'credit', 'limit'],
        }
        for (const key of keys[study.id]) refs.push(sources[key])
      }
      output.push(
        '### [' + study.name + '](https://inference-lab.lei6393.com/#' + study.id + ')',
        '',
        study.category + ' · ' + study.section + '　/　' + focusNames[study.focus],
        '',
        study.intro + (data ? ' ' + data.check : ''),
        '',
        ...refs.map((ref) => '- ' + location(ref)),
        '',
      )
    }
  }
  writeFileSync('SOURCE_INDEX.md', output.join('\n'))
  console.log(
    'Indexed',
    topics.length,
    'KV topics,',
    catalog.length,
    'lessons and',
    caseStudies.length,
    'cases.',
  )
  if (ucm)
    console.log('Verified locations and symbol text across', files.size, 'files in pinned local Git objects.')
} finally {
  await server.close()
}
