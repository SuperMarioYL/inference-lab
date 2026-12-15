import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Download, FileUp, X } from 'lucide-react'
import { layoutManifest, readManifest } from './manifest'
import type { Studio } from './useAtlas'
import {
  bf16Bits,
  bf16String,
  bytes,
  decodeAddress,
  fmt,
  hex,
  identity,
  sampleFile,
  sampleWindow,
  seq,
} from './address'
import {
  download,
  Axes,
  Bench,
  Block,
  Eq,
  Explain,
  Inline,
  Jump,
  Mode,
  ModelChoice,
  OrderChoice,
  PackingChoice,
  Part,
} from './Elements'

function Word({ bits }: { bits: number }) {
  const sign = bits >>> 15,
    exp = (bits >>> 7) & 255,
    m = bits & 127
  const binary = (v: number, num: number) => v.toString(2).padStart(num, '0')
  return (
    <div className="kv-word">
      <div className="kv-bits" aria-label="BF16 位域">
        <span>
          <code>{sign}</code>符号
        </span>
        <span>
          <code>{binary(exp, 8)}</code>指数 {exp}
        </span>
        <span>
          <code>{binary(m, 7)}</code>尾数 {m}
        </span>
      </div>
      <Eq>
        {hex(bits & 255)} {hex(bits >>> 8)}　→　0x{hex(bits, 4)}　→　{bf16String(bits)}
      </Eq>
      {exp === 255 ? (
        <p>{m ? 'NaN' : '无穷'}。先检查文件布局、精度和端序，再解释数值。</p>
      ) : (
        <p>
          按小端序组装。数值 = {sign ? '−' : ''}2<sup>{Math.max(1, exp) - 127}</sup> × ({exp ? 1 : 0} + {m}
          /128)。
        </p>
      )}
    </div>
  )
}

export function RawFile({ lab }: { lab: Studio }) {
  const { s, a, choose, file, attach, previewWord } = lab
  const layout = identity(s)
  const fileInput = useRef<HTMLInputElement>(null)
  const manifestInput = useRef<HTMLInputElement>(null)
  const [manifest, remember] = useState<ReturnType<typeof readManifest> | null>(null)
  const [manifestError, report] = useState('')
  const [manualAddress, input] = useState<string | null>(null)
  const [warning, warn] = useState('')
  const [selectedLane, lane] = useState(0)
  const [result, finish] = useState<{
    file: File
    start: number
    data?: Uint8Array
    error?: string
  } | null>(null)
  const sameSize = !file || file.file.size === a.objectSize
  const different = file && file.layout !== layout
  const focus = a.fileOffset + selectedLane
  const addressText = manualAddress ?? '0x' + hex(focus, 8)
  const span = 8 * 16
  const start = Math.max(0, Math.min(a.objectSize - span, Math.floor(focus / 16) * 16 - 48))
  useEffect(() => {
    if (!file || !sameSize) return
    let current = true
    const read = file.file.slice(start, start + span)
    read.arrayBuffer().then(
      (raw) => {
        if (current)
          finish(
            raw.byteLength === span
              ? { file: file.file, start, data: new Uint8Array(raw) }
              : { file: file.file, start, error: '实际读取不足 128 B。请重新选择完整文件。' },
          )
      },
      () => {
        if (current) finish({ file: file.file, start, error: '本地文件不可读，文件可能已被移动。' })
      },
    )
    return () => {
      current = false
    }
  }, [file, start, sameSize])
  const loaded = file && result?.file === file.file && result.start === start ? result : null
  const data = file ? (sameSize ? loaded?.data : undefined) : sampleWindow(a, start, span, lab.readWord)
  const relative = a.fileOffset - start
  const bits = data ? data[relative] + 256 * data[relative + 1] : null
  // The file inspector may intentionally be using a different layout.
  // Keep the 3D word in lockstep with the bytes that were actually read.
  const caption = `${file ? '本地文件' : '示例'} · L${s.layer}  ${a.part.name} [${s.slot}, ${s.head}, ${s.dim}]`
  useLayoutEffect(() => {
    previewWord({ bits, offset: a.fileOffset, caption })
    return () => previewWord(null)
  }, [previewWord, bits, a.fileOffset, caption])
  useEffect(() => {
    if (manualAddress !== null) input(null)
    if (warning) warn('')
  }, [focus, file, layout])
  function inspect(n: number) {
    const decoded = decodeAddress(a, n)
    if (decoded.kind === 'outside') {
      warn('请输入 0 到 ' + fmt(a.objectSize - 1) + ' 之间的十进制偏移或 0x 开头的十六进制偏移。')
      return
    }
    if (decoded.kind === 'padding') {
      warn(`0x${hex(n, 8)} 位于分片 ${decoded.shard} 的尾部补齐区，没有对应的张量元素。`)
      return
    }
    lane(decoded.lane)
    choose(decoded.coord)
    warn('')
  }
  function exportManifest() {
    if (bits === null) return
    const doc = layoutManifest(a, bits, file ? 'local-file' : 'synthetic')
    download('kv-layout.json', JSON.stringify(doc, null, 2))
  }
  async function restore(source: File) {
    report('')
    try {
      if (source.size > 65536) throw Error('请选择小于 64 KiB 的布局清单，裸文件请使用「读取本地文件」。')
      const doc = readManifest(await source.text())
      remember(doc)
      lane(0)
      choose(doc.selection, doc)
      input('0x' + hex(doc.offset, 8))
      warn('')
    } catch (e) {
      report(
        e instanceof SyntaxError
          ? '清单不是有效 JSON。'
          : e instanceof Error
            ? e.message
            : '清单读取失败。',
      )
    }
  }
  const fileError = file && !sameSize
  return (
    <>
      <Bench title="从设备分量到文件字节" actions={<Mode lab={lab} />}>
        <Inline>
          <ModelChoice lab={lab} />
          <Block lab={lab} />
          <PackingChoice lab={lab} />
          <OrderChoice lab={lab} />
          <Part lab={lab} />
        </Inline>
        <Axes lab={lab} />
        <div className="kv-flow">
          <span>
            <small>视图起点</small>+{fmt(a.componentBase)} B
          </span>
          <span>
            <small>设备相对偏移</small>+{fmt(a.deviceOffset)} B
          </span>
          <span>
            <small>Shard {a.shardIndex} 起点</small>
            {fmt(a.shardOffset)} B
          </span>
          <span>
            <small>文件内位置</small>
            {fmt(a.fileOffset)} B
          </span>
        </div>
        <Eq>
          offset = {fmt(a.shardOffset)}（分片）+ {fmt(a.segmentOffset)}（段）+ {fmt(a.localOffset)}（段内）
        </Eq>
        <p>物理页 P{s.page} 决定设备取址。文件只打包这个逻辑块各层的内容，页号不再参与文件偏移。</p>
      </Bench>
      <Bench
        title={file ? '本地文件 · ' + file.file.name : '原始字节 · 可复现样本'}
        caption="仅按当前描述解析无头、未压缩、小端 BF16 对象。每次只读取选区附近的 128 B。文件不上传，不从内容推断模型或执行代码。"
      >
        <Inline>
          <input
            aria-label="选择本地裸 KV 文件"
            hidden
            type="file"
            ref={fileInput}
            onChange={(e) => {
              const source = e.target.files?.[0]
              if (source) {
                attach({ file: source, layout })
                finish(null)
                lane(0)
              }
              e.target.value = ''
            }}
          />
          <button className="kv-solid" onClick={() => fileInput.current?.click()}>
            <FileUp />
            {file ? '更换文件' : '读取本地文件'}
          </button>
          {file ? (
            <button
              className="kv-text"
              onClick={() => {
                attach(null)
                finish(null)
              }}
            >
              <X />
              返回示例
            </button>
          ) : (
            <button
              className="kv-text"
              onClick={() =>
                download(
                  'kv-' + s.model + '-' + s.order + '-' + s.mode + '.bin',
                  sampleFile(a, lab.readWord),
                )
              }
            >
              <Download />
              导出 {bytes(a.objectSize)} 样本
            </button>
          )}
          <button className="kv-text" disabled={fileError || bits === null} onClick={exportManifest}>
            <Download />
            导出布局清单
          </button>
          <input
            aria-label="选择布局清单"
            hidden
            type="file"
            accept=".json,application/json"
            ref={manifestInput}
            onChange={(e) => {
              const source = e.target.files?.[0]
              if (source) void restore(source)
              e.target.value = ''
            }}
          />
          <button className="kv-text" onClick={() => manifestInput.current?.click()}>
            <FileUp />
            导入布局清单
          </button>
        </Inline>
        {manifestError && (
          <p role="alert" className="kv-warning">
            {manifestError}
          </p>
        )}
        {manifest && (
          <Explain>
            {manifest.layout === layout && manifest.offset === a.fileOffset ? (
              <>
                清单位置 0x{hex(manifest.offset, 8)} 的期望值为 0x{hex(manifest.bits, 4)}，
                {bits === null
                  ? '等待匹配的字节。'
                  : (file ? '本地文件' : '合成样本') +
                    (bits === manifest.bits ? '在此处吻合。' : '在此处不吻合。')}
                单个值不能验证整个对象。
              </>
            ) : (
              <button
                className="kv-text"
                onClick={() => {
                  choose(manifest.selection, manifest)
                  lane(0)
                }}
              >
                回到清单记录的位置 0x{hex(manifest.offset, 8)}
              </button>
            )}
            <button
              className="kv-text"
              onClick={() => {
                remember(null)
                report('')
              }}
            >
              移除清单
            </button>
          </Explain>
        )}
        {fileError ? (
          <Explain>
            文件为 {fmt(file.file.size)} B，当前布局要求 {fmt(a.objectSize)}{' '}
            B。已停止解释。请选择相符的规格或返回内置样本。
          </Explain>
        ) : (
          <>
            {different && (
              <Explain>
                文件选入时的解释为 <code>{file.layout}</code>。当前按 <code>{layout}</code>{' '}
                重新解释相同字节。长度相同不能证明布局兼容。
              </Explain>
            )}
            {file && !different && (
              <p>文件长度符合假设，尚未验证内容、模型或序列身份。请用写入端的布局清单核对。</p>
            )}
            <form
              className="kv-address-input"
              onSubmit={(e) => {
                e.preventDefault()
                const raw = addressText.trim()
                inspect(/^(?:[0-9]+|0x[0-9a-f]+)$/i.test(raw) ? Number(raw) : NaN)
              }}
            >
              <label>
                文件偏移{' '}
                <input
                  aria-label="文件偏移"
                  spellCheck={false}
                  value={addressText}
                  onChange={(e) => input(e.target.value)}
                />
              </label>
              <button type="submit" className="kv-text">
                反查坐标 <ArrowRight />
              </button>
              {a.pad > 0 && (
                <button
                  type="button"
                  className="kv-text"
                  onClick={() => {
                    const n = a.shardOffset + a.logicalShard
                    input('0x' + hex(n, 8))
                    inspect(n)
                  }}
                >
                  检查对齐区
                </button>
              )}
            </form>
            {warning && (
              <p role="alert" className="kv-warning">
                {warning}
              </p>
            )}
            {loaded?.error && <p role="alert">{loaded.error}</p>}
            {data && bits !== null ? (
              <div className="kv-hex-split">
                <div className="kv-scroll">
                  <div className="kv-hex">
                    <div>
                      <b>OFFSET</b>
                      {seq(16).map((i) => (
                        <span key={i}>{hex(i, 2)}</span>
                      ))}
                    </div>
                    {seq(span / 16).map((i) => (
                      <div key={i}>
                        <b>{hex(start + i * 16, 8)}</b>
                        {seq(16).map((j) => {
                          const k = i * 16 + j
                          const pos = start + k
                          const pad = pos % a.shardSize >= a.logicalShard
                          return (
                            <button
                              key={j}
                              aria-label={'字节 0x' + hex(pos, 8)}
                              aria-pressed={k === relative || k === relative + 1}
                              title={pad ? '补齐字节' : fmt(pos) + ' B'}
                              className={pad ? 'pad' : pos === focus ? 'focus' : ''}
                              onClick={() => {
                                input('0x' + hex(pos, 8))
                                inspect(pos)
                              }}
                            >
                              {hex(data[k])}
                            </button>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                </div>
                <Word bits={bits} />
              </div>
            ) : (
              !loaded?.error && <p>读取本地字节…</p>
            )}
            <p>
              {file
                ? '点击两个字节中的任意一个可反查同一 BF16 元素。'
                : lab.readWord ? '按请求的教学投影导出 BF16。位置仅用于布局试算，未写入的槽不代表有效缓存。' : '独立布局样本按逻辑坐标合成，补齐区置零。改用 HND 重排后，地址会变，数值不变。'}{' '}
              坐标回查结果同步到顶部路径。生产对象的补齐区不保证为零。JSON
              是实验额外生成的清单，包含所选坐标与一个样本值，不属于 UCM 文件。
            </p>
          </>
        )}
        <Jump lab={lab} id={21}>
          继续看这些字节由几次 I/O 交付
        </Jump>
      </Bench>
    </>
  )
}

export function BFloatProbe() {
  const [text, set] = useState('1.5')
  const value = Number(text)
  const valid = text.trim() !== '' && Number.isFinite(value) && Number.isFinite(Math.fround(value))
  const bits = bf16Bits(value)
  return (
    <Bench
      title="在本地检查 BF16 位域"
      caption="从 FP32 向最近偶数舍入，观察截断有效位引起的变化。它与存储层压缩是两次独立的数值变换。"
    >
      <Inline>
        <label className="kv-pick">
          输入值
          <input aria-label="浮点输入" value={text} onChange={(e) => set(e.target.value)} />
        </label>
        {[1.5, 1.501, -0.125, 0.1].map((v) => (
          <button key={v} className="kv-text" onClick={() => set(String(v))}>
            {v}
          </button>
        ))}
      </Inline>
      {valid ? <Word bits={bits} /> : <p role="alert">请输入有限的 FP32 数值。</p>}
    </Bench>
  )
}
