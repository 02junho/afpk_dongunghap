// 벡터 비교 실험 공용: 조각 나누기 · 검색 3종(e5-small · bge-m3 · 키워드) · 정답표
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export const HERE = dirname(fileURLToPath(import.meta.url))
export const squash = (s: string) => s.replace(/\s/g, '')

export interface Key { answer: string; accept?: string[]; kind: '명시' | '해석' | '계산' | '없음'; evidence: string | null; note?: string }
export const loadKey = (): Record<string, Key> => JSON.parse(readFileSync(join(HERE, 'data/answer-key.json'), 'utf8')).slots

/** 줄 단위로 약 size 자씩 묶고, 앞 조각의 끝 overlap 자 정도를 다음 조각 앞에 다시 넣는다 */
export function chunkText(text: string, size = 500, overlap = 100): string[] {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  const chunks: string[] = []
  let cur: string[] = []
  let len = 0
  for (const l of lines) {
    if (len + l.length > size && cur.length) {
      chunks.push(cur.join('\n'))
      const keep: string[] = []
      let k = 0
      for (let i = cur.length - 1; i >= 0 && k + cur[i].length <= overlap; i--) { keep.unshift(cur[i]); k += cur[i].length }
      cur = keep; len = k
    }
    cur.push(l); len += l.length
  }
  if (cur.length) chunks.push(cur.join('\n'))
  return chunks
}

export const dot = (a: Float32Array | number[], b: Float32Array | number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s }

// ── 임베딩 (내 컴퓨터에서 돈다. 모델 파일은 exp/vector/models 에 한 번 내려받는다) ──
export type Method = 'e5-small' | 'bge-m3' | 'keyword'
const MODELS = {
  'e5-small': { id: 'Xenova/multilingual-e5-small', pooling: 'mean' as const, q: 'query: ', p: 'passage: ' },
  'bge-m3': { id: 'Xenova/bge-m3', pooling: 'cls' as const, q: '', p: '' },
}
const pipes: Record<string, any> = {}
async function embedder(m: 'e5-small' | 'bge-m3') {
  if (pipes[m]) return pipes[m]
  const t = await import('@huggingface/transformers')
  t.env.cacheDir = join(HERE, 'models')
  pipes[m] = await t.pipeline('feature-extraction', MODELS[m].id, { dtype: 'q8' })
  return pipes[m]
}
export async function embed(m: 'e5-small' | 'bge-m3', texts: string[], kind: 'q' | 'p'): Promise<Float32Array[]> {
  const pipe = await embedder(m)
  const out: Float32Array[] = []
  for (const t of texts) {
    const r = await pipe(MODELS[m][kind] + t, { pooling: MODELS[m].pooling, normalize: true })
    out.push(r.data as Float32Array)
  }
  return out
}

// ── 키워드 검색: 한글 두 글자 조각(bigram) BM25 ──
const grams = (s: string) => { const t = squash(s).toLowerCase(); const g: string[] = []; for (let i = 0; i < t.length - 1; i++) g.push(t.slice(i, i + 2)); return g }
export function bm25(query: string, chunks: string[], k1 = 1.5, b = 0.75): number[] {
  const docs = chunks.map(grams)
  const avg = docs.reduce((a, d) => a + d.length, 0) / docs.length
  const df = new Map<string, number>()
  for (const d of docs) for (const g of new Set(d)) df.set(g, (df.get(g) ?? 0) + 1)
  const q = [...new Set(grams(query))]
  return docs.map(d => {
    const tf = new Map<string, number>(); for (const g of d) tf.set(g, (tf.get(g) ?? 0) + 1)
    let s = 0
    for (const g of q) {
      const f = tf.get(g); if (!f) continue
      const idf = Math.log(1 + (docs.length - df.get(g)! + 0.5) / (df.get(g)! + 0.5))
      s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.length / avg))
    }
    return s
  })
}

/** 칸 하나의 검색어: 질문 문장 + 앱이 AI에게 주는 '찾을 것' 설명 (예시 값은 정답이라 넣지 않는다) */
export const slotQuery = (s: { question: string; find: string }) => `${s.question} ${s.find}`

/** 방법별로 칸마다 조각 순위(점수 높은 순 인덱스) */
export async function rankAll(method: Method, slots: { key: string; question: string; find: string }[], chunks: string[]): Promise<Record<string, number[]>> {
  const out: Record<string, number[]> = {}
  if (method === 'keyword') {
    for (const s of slots) { const sc = bm25(slotQuery(s), chunks); out[s.key] = sc.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map(x => x[1]) }
    return out
  }
  const P = await embed(method, chunks, 'p')
  const Q = await embed(method, slots.map(slotQuery), 'q')
  slots.forEach((s, i) => { out[s.key] = P.map((p, j) => [dot(Q[i], p), j]).sort((a, b) => b[0] - a[0]).map(x => x[1]) })
  return out
}
