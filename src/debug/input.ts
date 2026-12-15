import type { RequestTrace } from '../flow/trace'

// The fixture already has IDs. Captions make a readable excerpt without
// pretending to reproduce a tokenizer or changing the cache keys.
export const excerpts = [
  { start: 1, text: ['请', '阅读', '这份', '记录', '，', '根据', '数据', '回答', '问题', '。'] },
  { start: 129, text: ['清晨', '，', '海风', '吹过', '安静', '的', '码头', '。', '渔船', '出发'] },
  { start: 257, text: ['中午', '，', '阳光', '照在', '海面', '上', '，', '浪花', '很', '亮'] },
  { start: 385, text: ['傍晚', '，', '第一', '艘', '渔船', '驶回', '了', '港口', '。', '天色'] },
  { start: 505, text: ['根据', '记录', '，', '第一', '艘', '渔船', '何时', '返回', '港口', '？'] },
]
export function positionText(r: RequestTrace, at: number) {
  if (r.tokens[at] !== at + 1 || at >= r.input.length) return ''
  const part = excerpts.find((x) => at >= x.start - 1 && at < x.start - 1 + x.text.length)
  return part?.text[at + 1 - part.start] ?? ''
}
