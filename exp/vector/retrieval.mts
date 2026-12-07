// 1단계: AI 호출 없이 검색 적중률만 잰다 (비용 0원)
// 칸마다 정답 근거 문구가 상위 k개 조각 안에 들어왔는가. 근거가 없는 칸(kind=없음)은 빼고 센다.
//   node --import tsx exp/vector/retrieval.mts [문서 파일=data/bonmun.txt]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { SLOTS } from '../../src/data/template'
import { HERE, chunkText, loadKey, rankAll, squash, type Method } from './lib.mts'

const docFile = process.argv[2] ?? join(HERE, 'data/bonmun.txt')
const doc = readFileSync(docFile, 'utf8')
const key = loadKey()
const chunks = chunkText(doc)
const sq = chunks.map(squash)
const withEv = SLOTS.filter(s => key[s.key].evidence)

// 근거 문구가 조각 경계에 걸려 어느 조각에도 통째로 없으면 검색 탓이 아니므로 따로 본다
const covered = withEv.filter(s => sq.some(c => c.includes(squash(key[s.key].evidence!))))
console.log(`문서 ${doc.length}자 · 조각 ${chunks.length}개 (평균 ${Math.round(chunks.reduce((a, c) => a + c.length, 0) / chunks.length)}자) · 근거 있는 칸 ${withEv.length} · 근거가 한 조각 안에 통째로 있는 칸 ${covered.length}`)

const result: any = { doc: docFile.split('/').pop(), docChars: doc.length, chunks: chunks.length, slotsWithEvidence: withEv.length, methods: {} }
for (const m of ['keyword', 'e5-small', 'bge-m3'] as Method[]) {
  const t0 = Date.now()
  const rank = await rankAll(m, SLOTS as any, chunks)
  const ms = Date.now() - t0
  const hitAt = (k: number) => covered.filter(s => rank[s.key].slice(0, k).some(i => sq[i].includes(squash(key[s.key].evidence!)))).length
  const miss4 = covered.filter(s => !rank[s.key].slice(0, 4).some(i => sq[i].includes(squash(key[s.key].evidence!)))).map(s => `${s.key}(${key[s.key].kind})`)
  result.methods[m] = { hit1: hitAt(1), hit4: hitAt(4), hit8: hitAt(8), of: covered.length, ms, miss4 }
  console.log(`${m.padEnd(9)} 적중 @1 ${hitAt(1)}/${covered.length} · @4 ${hitAt(4)}/${covered.length} · @8 ${hitAt(8)}/${covered.length} · ${(ms / 1000).toFixed(1)}초 · @4 놓침: ${miss4.join(', ') || '없음'}`)
}
mkdirSync(join(HERE, 'out'), { recursive: true })
writeFileSync(join(HERE, 'out', `retrieval-${result.doc.replace(/\W+/g, '_')}.json`), JSON.stringify(result, null, 2))
