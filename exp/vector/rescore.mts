// 3단계: 이미 받아 둔 AI 응답(out/*.raw.json)을 바뀐 규칙으로 다시 채점한다 (AI 호출 없음, 0원)
// 바뀐 것: ① 값이 근거 문장 안에 그대로 있는지 검사(foundInQuote) ② 표 머리 단위 붙여 읽기 ③ '이하 · 이내 · 까지' 꼬리말
// 전과 후를 같은 AI 응답으로 비교하므로, 차이는 오직 규칙에서 나온다.
//   node --import tsx exp/vector/rescore.mts
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { SLOTS } from '../../src/data/template'
import { parsePlanOutput } from '../../src/extract/plan'
import { HERE, loadKey } from './lib.mts'

const key = loadKey()
const body = readFileSync(join(HERE, 'data/bonmun.txt'), 'utf8')
const g = readFileSync(join(HERE, 'data/guide.txt'), 'utf8').split('\n')
const half = Math.floor(g.length / 2)
const docs = { short: body, long: [g.slice(0, half).join('\n'), body, g.slice(half).join('\n')].join('\n') }

type F = ReturnType<typeof parsePlanOutput>[number]
function verdict(f: F) {
  const k = key[f.key]
  if (!f.found) return k.kind === '없음' ? '정답' : '비움'
  if (k.kind === '없음' || !f.quoteInDoc) return '지어냄'
  if (f.value && [k.answer, ...(k.accept ?? [])].includes(f.value)) return '정답'
  return f.value ? '틀림' : '변환 안 됨'
}

const rows: string[] = []
const all = { before: {} as Record<string, number>, after: {} as Record<string, number>, flagWrong: 0, flagRight: 0, wrong: 0, tableUnit: 0, runs: 0 }
rows.push('| 문서 | 방식 | 정답 전→후 | 틀림 전→후 | 변환 안 됨 전→후 | 경고가 붙은 틀린 값 | 경고가 붙은 맞는 값 | 표 단위로 읽은 값 |')
rows.push('|---|---|---|---|---|---|---|---|')
for (const d of ['short', 'long'] as const) for (const m of ['full', 'keyword', 'e5-small']) {
  const rf = join(HERE, 'out', `${d}-${m}.raw.json`), sf = join(HERE, 'out', `${d}-${m}.json`)
  if (!existsSync(rf)) continue
  const raw = JSON.parse(readFileSync(rf, 'utf8')).runs as any[]
  const old = JSON.parse(readFileSync(sf, 'utf8')).runs as any[]
  const acc = { b: { 정답: 0, 틀림: 0, 변환: 0 }, a: { 정답: 0, 틀림: 0, 변환: 0 }, flagWrong: 0, flagRight: 0, tu: 0 }
  raw.forEach((runRaw, ri) => {
    // 전: 저장된 채점 (틀림 중 값이 없으면 변환 안 됨)
    for (const s of old[ri].slots) {
      if (s.v === '정답' || s.v === '비움(정답)') acc.b.정답++
      else if (s.v === '틀림') s.value === null ? acc.b.변환++ : acc.b.틀림++
    }
    // 후: 같은 응답을 지금 코드로 다시 읽는다
    const finds: F[] = m === 'full'
      ? parsePlanOutput(runRaw[0], docs[d])
      : runRaw.flatMap((x: any) => { const s = SLOTS.find(y => y.key === x.key)!; try { return parsePlanOutput(x.text, docs[d], [s]) } catch { return [] } })
    for (const f of finds) {
      const v = verdict(f)
      if (v === '정답') acc.a.정답++
      else if (v === '틀림') acc.a.틀림++
      else if (v === '변환 안 됨') acc.a.변환++
      if (f.tableUnit) acc.tu++
      if (f.foundInQuote === false) (v === '정답' ? acc.flagRight++ : acc.flagWrong++)
    }
  })
  const n = raw.length
  const avg = (x: number) => (x / n).toFixed(1).replace(/\.0$/, '')
  rows.push(`| ${d === 'short' ? '본문' : '긴 문서'} | ${m === 'full' ? '전체 넣기' : `칸별 검색(${m})`} | ${avg(acc.b.정답)} → ${avg(acc.a.정답)} | ${avg(acc.b.틀림)} → ${avg(acc.a.틀림)} | ${avg(acc.b.변환)} → ${avg(acc.a.변환)} | ${acc.flagWrong} | ${acc.flagRight} | ${acc.tu} |`)
}
console.log('3회 평균. "경고가 붙은 …"과 "표 단위로 읽은 값"은 3회 합계\n')
console.log(rows.join('\n'))
writeFileSync(join(HERE, 'out', 'rescore.md'), rows.join('\n') + '\n')
