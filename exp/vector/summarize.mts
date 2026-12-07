// out/*.json → 조건별 표 (3회 평균과 범위). 가격은 저장소 메모(.env.example)의 $2 / $10 per MTok — 공식 가격 확인 안 됨
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { HERE } from './lib.mts'

const PRICE_IN = 2 / 1e6, PRICE_OUT = 10 / 1e6
const rows: string[] = []
const fmt = (xs: number[], d = 0) => {
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length
  const lo = Math.min(...xs), hi = Math.max(...xs)
  return lo === hi ? avg.toFixed(d) : `${avg.toFixed(d)} (${lo.toFixed(d)}~${hi.toFixed(d)})`
}
rows.push('| 문서 | 방식 | 정답 /30 | 명시 /16 | 해석 /11 | 틀림 | 규칙 변환 안 됨 | 지어냄 | 비움 | 근거 일치 | 가이드에서 온 값 | 입력 토큰 | 출력 토큰 | 비용($) | 시간(초) |')
rows.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
const perSlot: Record<string, Record<string, string>> = {}
for (const d of ['short', 'long']) for (const m of ['full', 'keyword', 'e5-small']) {
  const f = join(HERE, 'out', `${d}-${m}.json`)
  if (!existsSync(f)) continue
  const j = JSON.parse(readFileSync(f, 'utf8'))
  const R = j.runs
  // '틀림' 중 값이 규칙으로 바뀌지 않은 것(예: '20% 이하', 단위 없는 '연금저축 50')은 따로 센다 — AI 오답이 아니라 앱 규칙이 못 읽은 것
  for (const r of R) { r.변환 = r.slots.filter((x: any) => x.v === '틀림' && x.value === null).length; r.틀림 = r.slots.filter((x: any) => x.v === '틀림' && x.value !== null).length }
  const g = (k: string) => R.map((r: any) => r[k])
  const cost = R.map((r: any) => r.inTok * PRICE_IN + r.outTok * PRICE_OUT)
  rows.push(`| ${d === 'short' ? `본문 ${j.docChars}자` : `긴 문서 ${j.docChars}자`} | ${m === 'full' ? '전체 넣기' : `칸별 검색(${m}, 상위 ${j.topK})`} | ${fmt(g('정답'), 1)} | ${fmt(g('명시_정답'), 1)} | ${fmt(g('해석_정답'), 1)} | ${fmt(g('틀림'), 1)} | ${fmt(g('변환'), 1)} | ${fmt(g('지어냄'), 1)} | ${fmt(g('비움'), 1)} | ${R.map((r: any) => `${r.근거일치}/${r.값낸칸}`).join(', ')} | ${fmt(g('가이드에서옴'), 1)} | ${fmt(g('inTok'))} | ${fmt(g('outTok'))} | ${fmt(cost, 3)} | ${fmt(R.map((r: any) => r.ms / 1000), 1)} |`)
  // 칸별: 3회 판정을 이어 붙인 한 줄 (예: 정정틀)
  for (const r of R) for (const s of r.slots) {
    perSlot[s.key] ??= {}
    perSlot[s.key][`${d}-${m}`] = (perSlot[s.key][`${d}-${m}`] ?? '') + ({ '정답': '○', '비움(정답)': '○', '틀림': s.value === null ? '△' : '×', '지어냄': '!', '비움': '-' } as any)[s.v]
  }
}
console.log(rows.join('\n'))
console.log('\n칸별 (○ 정답, × 틀림, △ 규칙 변환 안 됨, ! 지어냄, - 비움; 3회)')
const cols = ['short-full', 'short-keyword', 'short-e5-small', 'long-full', 'long-keyword', 'long-e5-small']
console.log('| 칸 | ' + cols.join(' | ') + ' |')
console.log('|---|' + cols.map(() => '---').join('|') + '|')
for (const [k, v] of Object.entries(perSlot)) console.log(`| ${k} | ${cols.map(c => v[c] ?? '').join(' | ')} |`)
