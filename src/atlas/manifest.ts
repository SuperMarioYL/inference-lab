import {
  address,
  bf16String,
  identity,
  initialSelection,
  normalizeSelection,
  profiles,
  pageCount,
  type Selection,
  type Trace,
} from './address'

// A sidecar for the lab's uncompressed example only. The raw Posix payload has
// no such header. It is safe to share a layout without embedding the local file.
export function layoutManifest(a: Trace, bits: number, origin: 'local-file' | 'synthetic') {
  return {
    schema: 'inference-lab/raw-bf16/1',
    layout: identity(a.s),
    order: 'layer, component, dense tensor',
    endianness: 'little',
    selection: a.s,
    headCount: a.heads,
    layers: a.profile.layers,
    deviceRows: a.rows,
    components: a.parts,
    shardCount: a.shardCount,
    shardBytes: a.shardSize,
    bytes: a.objectSize,
    padding: a.pad,
    offset: a.fileOffset,
    bits,
    value: bf16String(bits),
    origin,
  }
}

export function readManifest(text: string) {
  const doc = JSON.parse(text)
  if (
    !doc ||
    doc.schema !== 'inference-lab/raw-bf16/1' ||
    typeof doc.selection !== 'object' ||
    !doc.selection
  ) {
    throw Error('仅支持本实验导出的 raw-bf16/1 布局清单。')
  }
  const keys = Object.keys(initialSelection) as (keyof Selection)[]
  const rows = doc.deviceRows ?? pageCount
  if (!Number.isSafeInteger(rows) || rows < 1 || rows > 2 ** 24) throw Error('无效的设备池行数。')
  const s = normalizeSelection(Object.fromEntries(keys.map((k) => [k, doc.selection[k]])), rows)
  if (keys.some((k) => s[k] !== doc.selection[k])) throw Error('清单中的模型、布局或坐标超出支持的范围。')
  if (
    !Number.isInteger(doc.bits) ||
    doc.bits < 0 ||
    doc.bits > 65535 ||
    !['synthetic', 'local-file'].includes(doc.origin)
  ) {
    throw Error('清单未提供有效的 BF16 位模式或数据来源。')
  }
  if (
    !Number.isInteger(doc.layers) ||
    doc.layers < 1 ||
    doc.layers > profiles[s.model].layers ||
    s.layer >= doc.layers
  )
    throw Error('清单中的本地层数不包含所选坐标。')
  const expected = layoutManifest(address(s, rows, doc.layers), doc.bits, doc.origin)
  for (const key of [
    'layout',
    'order',
    'endianness',
    'headCount',
    'layers',
    'shardCount',
    'shardBytes',
    'bytes',
    'padding',
    'offset',
    'value',
  ] as const) {
    if (expected[key] !== doc[key]) throw Error('清单字段 ' + key + ' 与按坐标推导的布局或数值不一致。')
  }
  if (
    !Array.isArray(doc.components) ||
    doc.components.length !== expected.components.length ||
    expected.components.some(
      (p, i) =>
        p.name !== doc.components[i]?.name ||
        p.width !== doc.components[i]?.width ||
        p.bytes !== doc.components[i]?.bytes,
    )
  ) {
    throw Error('清单的分量顺序或长度与模型规格不符。')
  }
  return expected
}
