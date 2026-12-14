import { ChevronUp, ChevronDown } from 'lucide-react'
import { rowCoordinate, clamp, fmt, hex, seq } from './address'
import type { Studio } from './useAtlas'
import { Jump } from './Elements'

export function TensorLens({ lab }: { lab: Studio }) {
  const { s, a, choose } = lab
  const at = s
  const rowSize = a.part.width * 2
  const row = Math.floor(a.inner / rowSize)
  const rows = s.block * a.heads
  const first = clamp(row - 3, 0, rows - 7)
  const atByte = (at.slot * a.tokenStride + at.head * a.headStride + at.dim) * 2
  return (
    <>
      <div className="kv-lens">
        <div>
          <div className="kv-row">
            <b>
              {a.part.name} · P{s.page} 的 {a.heads} 个头
            </b>
            <code>
              s × d　{s.block} × {a.part.width}
            </code>
          </div>
          <div className="kv-slices" title="先选头，再点击矩阵定位行和通道">
            <svg
              viewBox="0 0 512 256"
              role="img"
              aria-label="二维张量，通过下方坐标滑块选择元素"
              onPointerDown={(e) => {
                const p = e.currentTarget.createSVGPoint()
                p.x = e.clientX
                p.y = e.clientY
                const local = p.matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
                if (local.x >= 0 && local.x < 512 && local.y >= 0 && local.y < 256)
                  choose({
                    dim: Math.floor((local.x / 512) * a.part.width),
                    slot: Math.floor((local.y / 256) * s.block),
                  })
              }}
            >
              <defs>
                <pattern
                  id="cellPattern"
                  patternUnits="userSpaceOnUse"
                  width={(512 / a.part.width) * 8}
                  height={(256 / s.block) * 8}
                >
                  <path d="M512 0H0V256" stroke="var(--accent)" fill="none" opacity=".6" />
                </pattern>
              </defs>
              <rect width={512} height={256} fill="var(--tint)" />
              <rect width={512} height={256} fill="url(#cellPattern)" />
              <path
                d={`M${(512 * (s.dim + 0.5)) / a.part.width} 0v256 M0 ${(256 * (s.slot + 0.5)) / s.block}h512`}
                stroke="var(--orange)"
                strokeWidth={2}
              />
            </svg>
          </div>
          <div className="kv-head-pick" role="group" aria-label="选择本地头">
            {seq(a.heads).map((i) => (
              <button
                key={i}
                aria-label={'本地头 H' + i}
                aria-pressed={s.head === i}
                onClick={() => choose({ head: i })}
              >
                H{i}
              </button>
            ))}
          </div>
          <div className="kv-row">
            <small>点选平面定位元素</small>
            <code>
              [s{at.slot}, h{at.head}, d{at.dim}]　+{fmt(atByte)} B
            </code>
          </div>
        </div>
        <div className="kv-neighbors">
          <div className="kv-row">
            <b>物理相邻行 · {s.order}</b>
            <small>每行 {rowSize} B</small>
          </div>
          <div>
            <div>
              <span>分量内行首</span>
              <span>位置 s</span>
              <span>头 h</span>
              <span>通道 d{s.dim}</span>
            </div>
            {seq(7).map((i) => {
              const r = first + i
              const coord = rowCoordinate(a, r)
              return (
                <button
                  key={r}
                  aria-pressed={r === row}
                  onClick={() => choose(coord)}
                  aria-label={'物理行 ' + r}
                >
                  <span>+{fmt(r * rowSize)}</span>
                  <span>{coord.slot}</span>
                  <span>{coord.head}</span>
                  <span>+{fmt(r * rowSize + s.dim * 2)}</span>
                </button>
              )
            })}
          </div>
          <div className="kv-row">
            <button className="kv-text" disabled={!row} onClick={() => choose(rowCoordinate(a, row - 1))}>
              <ChevronUp />
              上一行
            </button>
            <code>
              {row + 1} / {rows}
            </code>
            <button
              className="kv-text"
              disabled={row === rows - 1}
              onClick={() => choose(rowCoordinate(a, row + 1))}
            >
              下一行
              <ChevronDown />
            </button>
          </div>
          <Jump lab={lab} id={17}>
            在文件 0x{hex(a.fileOffset, 8)} 检查字节
          </Jump>
        </div>
      </div>
      <p>
        切片按本地头展开，横轴为通道 d，纵轴为页内位置 s。 这里平铺当前头。橙色十字定位选中值。
        {a.heads === 1
          ? '单头时，物理相邻行只推进位置。'
          : s.order === 'NHD'
            ? 'NHD 先遍历头。前进一步通常会移到另一个切片。'
            : 'HND 先遍历位置。前进一步通常会移到同一个切片的下一行。'}
      </p>
    </>
  )
}
