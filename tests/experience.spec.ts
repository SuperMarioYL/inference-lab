import {
  test,
  expect,
  open,
  button,
  field,
  preset,
  fit,
  next,
  step,
  jump,
  phase,
  snap,
  depth,
  details,
} from './browser'

test('R17 occupies one canvas from topology through sampling and deferred release', async ({ page }) => {
  test.setTimeout(75000)
  await open(page, 'lab?case=3')
  await step(page, 'setup')
  const canvas = await page.locator('canvas').elementHandle()
  await snap(page, 'scene')
  await button(page, '拆解').click()
  await snap(page, 'exploded')
  await button(page, '收拢').click()
  await button(page, '切换主题').click()
  await snap(page, 'scene-light')
  await button(page, '切换主题').click()
  await button(page, '调整实验条件').click()
  await button(page, '发起请求 R17').click()
  await step(page, 'entry')
  await expect(button(page, '播放')).toBeVisible()
  await snap(page, 'ingress')
  await next(page)
  await step(page, 'queue')
  await next(page)
  await step(page, 'lookup')
  await details(page)
  await expect(page.locator('.request-inspector')).toContainText('未分配')
  await next(page)
  await step(page, 'allocate')
  await expect(page.locator('.request-inspector')).toContainText('7 × 128 + 5 = 901')
  await snap(page, 'pool')
  await next(page)
  await step(page, 'dispatch')
  await next(page)
  await step(page, 'wait')
  await expect(page.locator('.state-values b')).toHaveText(['384', '128', '256'])
  await expect(page.locator('.request-inspector')).toContainText('WAITING_FOR_REMOTE_KVS')
  await expect(page.locator('.request-inspector')).toContainText('0 B')
  await button(page, '定位 B1 → HBM').click()
  await expect(page.locator('.object-condition')).toContainText('50%')
  await button(page, '定位 B2 读取').click()
  await expect(page.locator('.object-condition')).toContainText('已拷入，待整批回执')
  await expect(page.locator('.state-values b')).toHaveText(['384', '128', '256'])
  await expect(button(page, '追踪选中位置')).toContainText('#134')
  await snap(page, 'transfer')
  await button(page, '逻辑块 B2').click()
  await expect(page.locator('.request-inspector')).toContainText('8 MiB')
  await button(page, '逻辑块 B1').click()
  const wall = await field(page, '执行时刻').inputValue()
  for (const name of ['L3 · 块表', 'L4 · 张量', 'L5 · 字节']) {
    await depth(page, name)
    await expect(field(page, '执行时刻')).toHaveValue(wall)
    await expect(page.locator('.request-world')).toHaveAttribute('data-depth', name[1])
    if (name[1] === '4') await snap(page, 'tensor')
  }
  await expect(page.locator('.request-inspector')).toContainText('4,331,392 B')
  await expect(page.locator('.request-inspector')).toContainText('-0.2480469')
  await snap(page, 'bits')
  await button(page, '返回上一级').click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'tensor')
  await button(page, '回到事件').click()
  await step(page, 'wait')
  await next(page)
  await step(page, 'receive')
  await next(page)
  await expect(page.locator('.consequence')).toContainText('130')
  await phase(page, 'Prefill')
  await step(page, 'prefill')
  await page.getByText('哪些查询使用它？').click()
  await snap(page, 'attention')
  // The first chunk ends at Q448. Q514 does not run until the third.
  await expect(field(page, '查询位置')).toHaveValue('448')
  await button(page, '返回上一级').click()
  await jump(page, '首个 token 返回')
  await step(page, 'first')
  await phase(page, 'Decode')
  await step(page, 'queue')
  await next(page)
  await step(page, 'decode')
  await jump(page, '返回最后一个结果')
  await step(page, 'finish')
  await next(page)
  await step(page, 'drain')
  await next(page)
  await step(page, 'release')
  await expect(page.locator('.state-values b')).toHaveText(['4 / 4', '517', '0'])
  await expect(page.locator('.request-inspector')).toContainText('B3')
  expect(await canvas!.evaluate((el) => el === document.querySelector('canvas'))).toBe(true)
  await snap(page, 'release')
  await page.getByText('用已完成的前缀重放').click()
  await expect(page.locator('main')).toHaveAttribute('data-arm', 'B')
  await expect(page.locator('.difference')).toContainText('输入计算量')
})

test('configuration uses the same ten presets and the path actually changes', async ({ page }) => {
  test.setTimeout(60000)
  await open(page, 'lab?case=3')
  for (let n = 1; n <= 10; n++) {
    await preset(page, n)
    await button(page, '调整实验条件').click()
    await expect(page.locator('.pager-count')).toContainText(String(n).padStart(2, '0'))
    await button(page, '发起请求 R17').click()
    await step(page, 'entry')
    const all = await field(page, '跳转事件').locator('option').allTextContents()
    const path = all.join('|')
    if (n === 1) expect(path).not.toContain('等待外部 KV')
    if (n === 4) expect(path).toContain('抢占')
    if (n === 6) expect(path).toContain('EP')
    if (n === 7) {
      await jump(page, '向 Decode 实例交接 KV')
      await snap(page, 'handoff')
    }
    if (n === 8) expect(path).toContain('等待第一层数据')
    if (n === 9) expect(path).toContain('回滚到有效前缀')
    if (n === 10) {
      expect(path).toContain('向 P 端交付媒体表示')
      expect(path).toContain('验证候选')
      await jump(page, '并行验证候选序列')
      await expect(page.locator('.annotations')).toContainText('接受前缀 2 / 2')
      await expect(page.locator('.diagram-labels')).toContainText('额外输出')
      await snap(page, 'draft-verification')
    }
    await jump(page, '归还物理页引用')
    await step(page, 'release')
    await button(page, '更换场景').click()
  }
})

test('two independent executions diverge on failure, keep their cursors and support URL restoration', async ({
  page,
}) => {
  await open(page, 'run?case=3&step=6')
  await step(page, 'wait')
  await details(page)
  await button(page, '逻辑块 B4').click()
  await expect(field(page, '关注位置')).toHaveValue('514')
  await expect(page).toHaveURL(/offset=5/)
  await page.reload()
  await details(page)
  await button(page, '逻辑块 B1').click()
  await expect(field(page, '关注位置')).toHaveValue('134')
  await button(page, '定位 B2 读取').click()
  const cursor = await field(page, '执行时刻').inputValue()
  await expect(page.locator('.object-condition')).toContainText('待整批回执')
  await button(page, '对照运行').click()
  const modal = page.getByRole('dialog')
  await button(modal, '加载失败').click()
  await button(modal, '生成对照 B').click()
  await expect(page.locator('main')).toHaveAttribute('data-arm', 'B')
  await expect(field(page, '执行时刻')).toHaveValue(cursor)
  await expect(page.locator('.object-condition')).toContainText('待整批回执')
  await page.getByText(/首次分歧/).click()
  await step(page, 'receive')
  await expect(page.locator('h1')).toContainText('无效')
  await expect(field(page, '跳转事件')).not.toContainText('异步写回完整块')
  await expect(field(page, '跳转事件')).not.toContainText('等待保存完成')
  await snap(page, 'invalid')
  await next(page)
  await expect(page.locator('.request-inspector')).toContainText('386')
  await snap(page, 'divergence')
  await button(field(page, '切换运行'), 'A').click()
  await step(page, 'resume')
  await expect(page.locator('h1')).toContainText('确认有效前缀')
  await jump(page, '归还物理页引用')
  await details(page, '对照')
  await page.getByText('回到 B 上次停留处').click()
  await step(page, 'resume')
  await expect(page).toHaveURL(/side=B.*step=8/)
  await page.reload()
  await step(page, 'resume')
  await details(page)
  await expect(page.locator('.consequence')).toContainText('386')
  await jump(page, '归还物理页引用')
  await step(page, 'release')
  await expect(page.locator('.state-values b')).toHaveText(['4 / 4', '517', '0'])
})

test('pick a physical allocation, open the corresponding tensor, return to the saved orbit', async ({
  page,
}) => {
  await open(page, 'run?case=3&step=4&view=pool')
  await step(page, 'allocate')
  const stage = page.locator('canvas')
  await page.waitForTimeout(825)
  const label = page.locator('.leaders [data-action="look:tensor"] circle')
  const center = await label.boundingBox()
  const bounds = (await stage.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width * 0.4, bounds.y + bounds.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.59, { steps: 20 })
  await page.mouse.up()
  await page.waitForTimeout(750)
  const shifted = await label.boundingBox()
  expect(Math.abs(center!.x - shifted!.x) + Math.abs(center!.y - shifted!.y)).toBeGreaterThan(4)
  await page.locator('.annotation[data-object="look:tensor"]').click()
  await page.waitForTimeout(870)
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'tensor')
  await button(page, '返回上一级').click()
  await page.waitForTimeout(940)
  const restored = (await label.boundingBox())!
  expect(Math.abs(restored.x - shifted!.x) + Math.abs(restored.y - shifted!.y)).toBeLessThan(9)
  await button(page, '视角复位').click()
  await page.waitForTimeout(920)
  // The projected position of the selected page is clear of the HTML labels.
  const pin = (await label.boundingBox())!
  await page.mouse.click(pin.x + pin.width / 2 - 8, pin.y + pin.height / 2)
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'tensor')
  await details(page)
  await expect(field(page, '关注位置')).toHaveValue('134')
  await page.waitForTimeout(870)
  const tensor = (await stage.boundingBox())!
  await stage.click({ position: { x: tensor.width * 0.56, y: tensor.height * 0.5 } })
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'bits')
  await expect(field(page, '关注位置')).not.toHaveValue('134')
})

test('manual rotation interrupts timed playback; scrub and step work after resuming', async ({ page }) => {
  await open(page, 'run?case=3&step=1')
  await page.keyboard.press('ArrowRight')
  await step(page, 'queue')
  await page.keyboard.press('ArrowLeft')
  await step(page, 'entry')
  await page.keyboard.press('Space')
  await expect(button(page, '暂停')).toBeVisible()
  const c = (await page.locator('canvas').boundingBox())!
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2)
  await page.mouse.down()
  await page.mouse.move(c.x + c.width / 2 + 50, c.y + c.height / 2 + 30, { steps: 8 })
  await page.mouse.up()
  await expect(button(page, '播放')).toBeVisible()
  const t = await field(page, '执行时刻').inputValue()
  await page.waitForTimeout(350)
  expect(await field(page, '执行时刻').inputValue()).toBe(t)
  await field(page, '执行时刻').press('End')
  await step(page, 'release')
  await field(page, '播放倍速').selectOption('4')
  await button(page, '播放').click()
  await expect(page.locator('main')).toHaveAttribute('data-event', 'release', { timeout: 22000 })
  await expect(button(page, '播放')).toBeVisible()
})

test('compare full and sliding attention on the same prompt and reopen Layout Group in place', async ({
  page,
}) => {
  await open(page, 'setup?case=5')
  await button(page, '发起请求 R17').click()
  await jump(page, '从最后一行计算 logits')
  await depth(page, 'L3 · 块表')
  await details(page)
  await expect(page.locator('.request-inspector')).toContainText('掩码允许')
  await button(field(page, '切换运行'), 'B').click()
  await expect(field(page, '关注位置')).toHaveValue('134')
  await expect(page.locator('.request-inspector')).toContainText('掩码排除')
  await expect(page.locator('.request-inspector')).toContainText('当前无映射')
  await page.getByText('为什么有 3 张块表？').click()
  await snap(page, 'group-comparison')
  await field(page, '缓存组').selectOption('0')
  await expect(page.locator('.request-inspector')).toContainText('掩码允许')
  await button(page, '原理索引').click()
  await page.getByRole('searchbox').fill('两类注意力')
  await page.locator('[data-topic="kv-06"]').click()
  await expect(page.locator('.study-panel')).toHaveAttribute('data-study', 'kv-06')
  const clock = await field(page, '执行时刻').inputValue()
  await field(page, 'SWA 层数').press('ArrowRight')
  await expect(field(page, '执行时刻')).toHaveValue(clock)
  await page.getByText('用这组层数重新执行 R17').click()
  await expect(page.locator('main')).toHaveAttribute('data-arm', 'B')
  await expect(page).toHaveURL(/b.sw=4/)
})

test('narrow screen, horizontal view and theme keep the command controls reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, 'lab?case=3')
  await fit(page)
  await snap(page, 'phone')
  await button(page, '选择案例').click()
  await expect(page.locator('.req-presets button')).toHaveCount(10)
  await button(page, '关闭').click()
  await button(page, '调整实验条件').click()
  await button(page, '发起请求 R17').click()
  for (let i = 0; i < 5; i++) await next(page)
  await step(page, 'wait')
  await snap(page, 'phone-wait')
  await fit(page)
  await depth(page, 'L4 · 张量')
  await snap(page, 'phone-tensor')
  await field(page, '跳转事件').selectOption('24')
  await step(page, 'decode')
  await expect(page.locator('.object-condition')).toContainText('Q515')
  await fit(page)
  await snap(page, 'phone-decode')
  await depth(page, 'L4 · 张量')
  await page.setViewportSize({ width: 844, height: 390 })
  await button(page, '切换主题').click()
  await fit(page)
  await snap(page, 'landscape')
})

test('input mutation recalculates complete-prefix reuse for both the old and the new trace', async ({
  page,
}) => {
  await open(page, 'slot')
  await details(page)
  await button(page, '修改第 6 个 token').click()
  await step(page, 'lookup')
  await expect(page.locator('.live-prefix b')).toHaveText(['4', '0', '14'])
  await button(page, '还原第 6 个 token').click()
  await expect(page.locator('.live-prefix b')).toHaveText(['4', '8', '6'])
  await open(page, 'run?case=3&step=3')
  await details(page)
  const keys = page.locator('.block-identity dd')
  const baseline = await keys.allTextContents()
  expect(baseline[1]).toBe(baseline[2])
  await field(page, '执行 Rank').selectOption('1')
  expect(await keys.nth(2).innerText()).not.toBe(baseline[1])
  await button(page, '修改第 134 个 token').click()
  await expect(page.locator('.live-prefix b')).toHaveText(['128', '0', '386'])
  await expect(keys.first()).toHaveText(baseline[0])
  await expect(keys.nth(1)).not.toHaveText(baseline[1])
  await expect(page).toHaveURL(/changed=133/)
  await page.reload()
  await details(page)
  await expect(page.locator('.live-prefix b')).toHaveText(['128', '0', '386'])
  await expect(field(page, '跳转事件')).not.toContainText('等待外部 KV')
})

test('configure before launch, reject an impossible allocation and recover in B', async ({ page }) => {
  await open(page, 'lab?case=3')
  await button(page, '调整实验条件').click()
  await page.getByRole('button', { name: /推理与并行/ }).click()
  const pool = field(page, 'KV 池 / Rank')
  await pool.fill('8')
  await pool.press('Enter')
  await expect(page.locator('.capacity-alert')).toBeVisible()
  await button(page, '发起请求 R17').click()
  await jump(page, '初始驻留超过块池容量')
  await step(page, 'reject')
  await button(page, '对照运行').click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('button', { name: /推理与并行/ }).click()
  await field(modal, 'KV 池 / Rank').fill('256')
  await field(modal, 'KV 池 / Rank').press('Enter')
  await button(modal, '生成对照 B').click()
  await jump(page, '归还物理页引用')
  await step(page, 'release')
  await details(page)
  await expect(page.locator('.state-values b')).toHaveText(['4 / 4', '517', '0'])
})

test('a layerwise task can be followed into storage and a hardware drill preserves the request', async ({
  page,
}) => {
  await open(page, 'setup?case=8')
  await button(page, '发起请求 R17').click()
  await jump(page, '等待第一层数据')
  await details(page)
  await button(page, '读取层 16').click()
  await expect(page.locator('.live-layers')).toContainText('L16')
  await snap(page, 'layerwise')
  const time = await field(page, '执行时刻').inputValue()
  await depth(page, 'L1 · 服务器')
  await page.locator('[data-object="rank:0"]').first().click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'chip')
  await button(page, '拆解').click()
  await snap(page, 'chip')
  await page.locator('[data-object="pool"]').first().click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'pool')
  await expect(field(page, '执行时刻')).toHaveValue(time)
})

test('custom token IDs, loading decisions and branch conditions survive manual setup changes', async ({
  page,
}) => {
  await open(page, 'lab?case=3')
  await button(page, '调整实验条件').click()
  await page.getByRole('button', { name: /请求与负载/ }).click()
  await page.locator('.req-token-input summary').click()
  await field(page, '输入 token ID').fill('51 52,53，54 55 56 57 58 59')
  await button(page, '使用这些 ID').click()
  await expect(field(page, '输入长度')).toHaveValue('9')
  await button(page, '发起请求 R17').click()
  await details(page)
  await expect(page.locator('.request-inspector')).toContainText('51 52 53 54 55')
  await expect(page).not.toHaveURL(/51,52/)
  await expect(field(page, '跳转事件')).not.toContainText('等待外部 KV')
  await button(page, '原理索引').click()
  await page.getByRole('searchbox').fill('Transformer')
  await page.locator('[data-topic="model"]').click()
  await snap(page, 'forward')
  await expect(page.locator('.study-panel')).toContainText('位置 1–9')
  await button(page, '返回请求现场').click()
  await step(page, 'entry')
})

test('shared P/D uses storage and verifies partial delivery before D samples', async ({ page }) => {
  await open(page, 'setup?case=7')
  await field(page, 'P/D 交接').selectOption('shared')
  await button(page, '发起请求 R17').click()
  await jump(page, 'D 端读取已发布的完整块')
  await details(page)
  await expect(page.locator('.request-inspector')).toContainText('计算 2 个输入位置')
  await snap(page, 'shared')
  await expect(page.locator('[data-kind="send"]')).toHaveCount(0)
  await next(page)
  await expect(page.locator('.state-values b').nth(1)).toHaveText('512')
})

test('the selected object can be followed across actual transfers and page generations', async ({ page }) => {
  await open(page, 'run?case=3&step=6')
  await button(page, '追踪选中位置').click()
  const history = page.getByRole('dialog')
  await expect(history).toContainText('绑定到 P7')
  await expect(history).toContainText('DRAM → HBM')
  await expect(history).not.toContainText('Posix → DRAM')
  await button(page, '关闭').click()
  await details(page)
  await button(page, '逻辑块 B2').click()
  await button(page, '追踪选中位置').click()
  await expect(history).toContainText('Posix → DRAM')
  await snap(page, 'lineage')
  await history.getByRole('button', { name: /Posix → DRAM/ }).click()
  await step(page, 'wait')
  await expect(field(page, '关注位置')).toHaveValue('262')
  await button(page, '追踪选中位置').click()
  await history.getByRole('button', { name: /查询位置 514/ }).click()
  await expect(field(page, '查询位置')).toHaveValue('514')
  await open(page, 'run?case=7&step=24')
  await step(page, 'handoff')
  await details(page)
  await expect(page.locator('.request-inspector')).toContainText('P/DP0/R0/KV/P7@1')
  await expect(page.locator('.request-inspector')).toContainText('D/DP0/R0/KV/P7@1')
})

test('comparison retains an identical token sequence and skips stages absent on one side', async ({
  page,
}) => {
  await open(page, 'run?case=3&step=6')
  await button(page, '对照运行').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, '仅用 HBM').click()
  await button(dialog, '生成对照 B').click()
  await expect(page.locator('.difference')).toContainText('跳过')
  await expect(page.locator('.compare-rows')).toContainText(/等待外部 KV\s*跳过/)
  await details(page)
  await expect(field(page, '关注位置')).toHaveValue('134')
  await button(field(page, '切换运行'), 'A').click()
  await expect(page.locator('main')).toHaveAttribute('data-arm', 'A')
  await step(page, 'wait')
  await expect(field(page, '关注位置')).toHaveValue('134')
})

test('adhoc profile changes and deep links keep one internally scrollable stage at compact widths', async ({
  page,
}) => {
  test.setTimeout(130000)
  await open(page, 'kv-17')
  for (const width of [390, 600, 844, 1100]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 810 })
    const targets = Array.from({ length: 30 }, (_, i) => 'kv-' + String(i + 1).padStart(2, '0'))
    for (const id of [...targets, 'boundary', 'rollback', 'critical', 'model', 'layerwise', 'tp', 'spec']) {
      await test.step(width + ' · ' + id, async () => {
        await page.evaluate((x) => (location.hash = x), id)
        await expect(page.locator('.study-panel')).toHaveAttribute('data-study', id)
        await fit(page)
        await expect(page.locator('.request-world canvas')).toBeVisible()
      })
    }
    await button(page, '更换场景').click()
    await fit(page)
    await button(page, '选择案例').click()
    await fit(page)
    await button(page, '关闭').click()
  }
})

test('an explicit position survives changes to topology, launch and a bookmark at initialization', async ({
  page,
}) => {
  await open(page, 'lab?case=3')
  await button(page, '调整实验条件').click()
  await page.locator('.sequence-strip button').nth(2).click()
  await field(page, '部署架构').selectOption('cluster')
  await expect(page.locator('.input-preview')).toContainText('262')
  await expect(page.locator('h1')).toContainText('自定义请求')
  await expect(page).toHaveURL(/token=261/)
  await page.reload()
  await button(page, '发起请求 R17').click()
  await expect(button(page, '追踪选中位置')).toContainText('#262')
  await phase(page, '引擎准备')
  await expect(page).toHaveURL(/step=0/)
  await page.reload()
  await step(page, 'boot')
  await expect(button(page, '追踪选中位置')).toContainText('#262')
})

test('RoPE, Softmax and BF16 share one selected attention row without advancing time', async ({ page }) => {
  await open(page, 'rope')
  const tick = await field(page, '执行时刻').inputValue()
  const row = page.locator('.value-row').filter({ hasText: '点积 / √d' })
  const dot = await row.innerText()
  await page.getByRole('switch', { name: '按位置旋转 Q 与 K' }).click()
  await expect(row).not.toHaveText(dot)
  await expect(field(page, '执行时刻')).toHaveValue(tick)
  await open(page, 'softmax')
  const weight = page.locator('.value-row').filter({ hasText: '归一化权重' })
  const start = await weight.innerText()
  await field(page, '注意力温度').press('End')
  await expect(weight).not.toHaveText(start)
  await page.getByText(/反查 BF16 字节/).click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'bits')
  await details(page)
  await expect(field(page, '关注位置')).toHaveValue('134')
  await expect(page.locator('.request-inspector')).toContainText('-0.2480469')
  await button(page, '返回上一级').click()
  await expect(field(page, '注意力温度')).toHaveValue('3')
})

test('change only R18, add or remove neighbors, and restore both scheduling decisions', async ({ page }) => {
  await open(page, 'run?case=3&step=6')
  await details(page)
  await expect(page.locator('.consequence')).toContainText('65 个计算位置')
  await button(page, '对照运行').click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('button', { name: /请求与负载/ }).click()
  await modal.locator('.queue-editor summary').click()
  await button(modal, '添加请求').click()
  await expect(field(modal, '并发请求')).toHaveValue('4')
  await button(modal, '移除 R20').click()
  await expect(field(modal, '并发请求')).toHaveValue('3')
  await button(modal, '等待 Prefill').click()
  await field(modal, 'R18 输入长度').fill('80')
  await field(modal, 'R18 输入长度').press('Enter')
  await button(modal, '生成对照 B').click()
  await step(page, 'wait')
  await details(page)
  await expect(page.locator('.consequence')).toContainText('128 个计算位置')
  await expect(page).toHaveURL(/b.peers=18\.80/)
  await page.reload()
  await step(page, 'wait')
  await details(page)
  await expect(page.locator('.consequence')).toContainText('128 个计算位置')
  await depth(page, 'L2 · 引擎')
  await expect(page.locator('.job-table button').nth(1)).toContainText('+64')
  await button(field(page, '切换运行'), 'A').click()
  await expect(page.locator('.job-table button').nth(1)).toContainText('+1')
  await expect(button(page, '追踪选中位置')).toContainText('#134')
})

test('a second node retains its global rank across physical and tensor drill-down', async ({ page }) => {
  await open(page, 'run?case=3&step=6&deployment=cluster&tp=8&rank=5&view=board')
  await details(page)
  await expect(field(page, '执行 Rank')).toHaveValue('5')
  await page.locator('[data-object="rank:5"]').click()
  await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'chip')
  await page.locator('[data-object="pool"]').first().click()
  await expect(page.locator('.request-inspector')).toContainText('/R5/KV/P7@1')
  await depth(page, 'L4 · 张量')
  await expect(field(page, '执行 Rank')).toHaveValue('5')
  await expect(field(page, '关注位置')).toHaveValue('134')
})

test('a complete manual replay keeps position 134 and follows every real query through the output projection', async ({
  page,
}) => {
  test.setTimeout(96000)
  await open(page, 'lab?case=3')
  await preset(page, 3)
  await button(page, '调整实验条件').click()
  await button(page, '发起请求 R17').click()
  await button(page, '上一步').click()
  const canvas = await page.locator('canvas').elementHandle()
  const readings: string[] = []
  const switches: Record<number, string> = {
    1: 'entry',
    3: 'lookup',
    4: 'allocate',
    5: 'dispatch',
    6: 'wait',
    7: 'receive',
    8: 'resume',
    11: 'prefill',
    16: 'save',
    21: 'sample',
    22: 'first',
    24: 'decode',
    28: 'decode',
    32: 'decode',
    36: 'drain',
    37: 'release',
  }
  const shots: Record<number, string> = {
    3: 'lookup',
    5: 'dispatch',
    7: 'valid',
    11: 'prefill-1',
    14: 'prefill-2',
    16: 'save',
    19: 'prefill-3',
    20: 'tp',
    21: 'logits',
    24: 'decode',
    34: 'last-output',
    35: 'retained-pages',
    36: 'drain',
  }
  const n = await field(page, '跳转事件').locator('option').count()
  expect(n).toBe(38)
  for (let index = 0; index < n; index++) {
    if (index) await next(page)
    await expect(page.locator('main')).toHaveAttribute('data-step', String(index))
    if (switches[index]) await step(page, switches[index])
    if (index === 0) await expect(page.locator('.spatial-notes')).toContainText('HBM')
    else await expect(page.locator('.annotations')).toBeVisible()
    await expect(page.locator('.diagram-labels')).toHaveCount(index === 0 ? 0 : 1)
    await expect(button(page, '追踪选中位置')).toContainText('#134')
    if (index >= 4 && index < 37) await expect(button(page, '追踪选中位置')).toContainText('P7')
    if (shots[index]) await snap(page, shots[index])
    if ([11, 14, 19, 24, 28, 32].includes(index)) {
      await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'forward')
      await details(page)
      await expect(page.locator('.forward-detail')).toContainText('槽 901')
      await button(page, '哪些查询使用它？').click()
      readings.push(await field(page, '查询位置').inputValue())
      await expect(field(page, '关注位置')).toHaveValue('134')
      await expect(page.locator('.math-origin')).toContainText('本轮查询')
      await button(page, '返回上一级').click()
      await expect(page.locator('main')).toHaveAttribute('data-step', String(index))
    }
    if (index === 24) {
      const time = await field(page, '执行时刻').inputValue()
      await button(page, '查看后台写回').click()
      await expect(page.locator('.operation-list')).toContainText('发布 B3')
      await expect(button(page, '追踪选中位置')).toContainText('P7')
      await expect(field(page, '执行时刻')).toHaveValue(time)
      await button(page, '返回上一级').click()
      await expect(page.locator('.forward-detail')).toContainText('B4 → P11')
      await expect(field(page, '执行时刻')).toHaveValue(time)
    }
    if (index === 21) {
      await expect(page.locator('.request-world')).toHaveAttribute('data-view', 'logits')
      await details(page)
      const last = await page.locator('.selected-note').innerText()
      await page.getByText(/回看 Q514 如何读取/).click()
      const value = await page
        .locator('.value-row')
        .filter({ hasText: '输出通道 64' })
        .locator('b')
        .innerText()
      expect(last).toContain(value)
      await button(page, '返回上一级').click()
      await step(page, 'sample')
    }
    if ([11, 14, 19, 21, 24, 28, 32].includes(index)) await button(page, '关闭详情').click()
  }
  expect(readings).toEqual(['448', '512', '514', '515', '516', '517'])
  expect(await canvas!.evaluate((el) => el === document.querySelector('canvas'))).toBe(true)
  await expect(page.locator('.object-condition')).toContainText('P7 引用已归还')
  await expect(page.locator('.annotations')).toContainText('130 行 Prefill 和 3 行 Decode')
  await details(page)
  await expect(page.locator('.use-summary')).toContainText('130 行 Prefill ＋ 3 行 Decode')
  await button(page, '追踪选中位置').click()
  const history = page.getByRole('dialog')
  await expect(history.locator('[aria-current="step"]')).toBeInViewport()
  await expect(history).toContainText('B1 未参与这次写回')
  await expect(history.getByRole('button', { name: /查询位置/ })).toHaveCount(6)
  await snap(page, 'token-134')
  await history.getByRole('button', { name: /已拷入，仍不可读/ }).click()
  await step(page, 'wait')
  await expect(page.locator('.object-condition')).toContainText('待整批回执')
  await button(page, '返回上一级').click()
  await step(page, 'release')
  await button(page, '追踪选中位置').click()
  await history.getByRole('button', { name: /查询位置 517/ }).click()
  await expect(field(page, '查询位置')).toHaveValue('517')
  await page.getByText(/反查 BF16 字节/).click()
  await expect(page.locator('.request-inspector')).toContainText('4,331,392')
  await expect(field(page, '关注位置')).toHaveValue('134')
  await button(page, '返回上一级').click()
  await button(page, '返回上一级').click()
  await step(page, 'release')
})

test('the request-key drill uses the selected 514-position chain and can rerun its 134th ID', async ({
  page,
}) => {
  await open(page, 'run?case=3&step=3')
  await details(page)
  await page.getByText('追踪父键和外部 BlockId').click()
  await expect(page.locator('.live-keys')).toContainText('修改 #134')
  const table = page.locator('.key-comparison')
  await expect(table.locator('button')).toHaveCount(5)
  await expect(table.locator('button').nth(1)).toContainText('7bc5f139')
  await expect(table.locator('button').nth(2)).toContainText('父键变化')
  await field(page, '执行 Rank').selectOption('1')
  await expect(table.locator('button').nth(1)).toContainText('c5caad41')
  await snap(page, 'r17-keys')
  await button(page, '修改第 134 个 token 并重新查询').click()
  await step(page, 'lookup')
  await expect(page.locator('.live-prefix b')).toHaveText(['128', '0', '386'])
  await expect(field(page, '跳转事件')).not.toContainText('等待外部 KV')
  await phase(page, 'Prefill')
  await expect(page.locator('h1')).toContainText('129–192')
  await expect(page.locator('.forward-detail')).toContainText('新建 K/V')
})

test('a long browser frame does not skip the entrance decision at 4×', async ({ page }) => {
  const clock = page.clock
  await clock.install({ time: new Date('2026-12-13T09:00:00Z') })
  await open(page, 'run?case=3&step=1')
  await clock.pauseAt(new Date('2026-12-13T09:01:00Z'))
  await field(page, '播放倍速').selectOption('4')
  await button(page, '播放').click()
  await expect(button(page, '暂停')).toBeVisible()
  // fastForward delivers only one frame after the gap. runFor resumes
  // regular animation frames, without changing the simulated KV clock.
  await clock.fastForward(1600)
  await step(page, 'entry')
  await clock.runFor(290)
  await step(page, 'queue')
  await clock.resume()
})
