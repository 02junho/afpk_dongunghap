// 2단계: 문서 전체 넣기(full) vs 칸별 검색 넣기(keyword · e5-small), 각 3회
// 프롬프트 · 모델 · 근거 대조는 앱과 같다 (buildPlanPrompt · parsePlanOutput · planValue).
// 근거 대조는 두 방식 모두 "문서 전체"와 한다 — 검색으로 넣은 조각이 아니라.
//   node --env-file=/Users/junho/dongunghap/.env --import tsx exp/vector/run.mts --doc short|long --mode full|keyword|e5-small [--runs 3]
import Anthropic from '@anthropic-ai/sdk'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { SLOTS } from '../../src/data/template'
import { buildPlanPrompt, parsePlanOutput } from '../../src/extract/plan'
import { PROMPT_VERSIONS } from '../../src/judge/prompt'
import { HERE, chunkText, loadKey, rankAll, squash, type Method } from './lib.mts'

const arg = (n: string, d?: string) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d }
const DOC = arg('doc', 'short') as 'short' | 'long'
const MODE = arg('mode', 'full') as 'full' | 'keyword' | 'e5-small'
const RUNS = Number(arg('runs', '3'))
const TOPK = 4
const CONC = 4

// ── 문서 ──
const body = readFileSync(join(HERE, 'data/bonmun.txt'), 'utf8')
let doc = body
if (DOC === 'long') {
  // 본문을 가운데에: 가이드 앞쪽 절반 + 본문 + 가이드 뒤쪽 절반
  const g = readFileSync(join(HERE, 'data/guide.txt'), 'utf8').split('\n')
  const half = Math.floor(g.length / 2)
  doc = [g.slice(0, half).join('\n'), body, g.slice(half).join('\n')].join('\n')
}
const bodySq = squash(body)

// ── AI 호출 (src/judge/text-llm.ts 와 같은 설정, 토큰 수를 받으려고 여기서 직접 부른다) ──
const client = new Anthropic({
  apiKey: process.env.LLM_API_KEY!, baseURL: process.env.LLM_BASE_URL || undefined,
  defaultHeaders: process.env.LLM_WORKSPACE_ID ? { 'anthropic-workspace-id': process.env.LLM_WORKSPACE_ID } : undefined,
})
const MODEL = process.env.LLM_MODEL!
async function call(prompt: string, maxTokens: number) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await client.messages.create({ model: MODEL, max_tokens: maxTokens, output_config: { effort: 'low' }, messages: [{ role: 'user', content: prompt }] } as any)
      if (res.stop_reason === 'max_tokens') throw new Error('max_tokens')
      return { text: res.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join(''), inTok: res.usage.input_tokens, outTok: res.usage.output_tokens }
    } catch (e) {
      if (attempt >= 4) throw e
      await new Promise(r => setTimeout(r, 2000 * attempt))
    }
  }
}
async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]) } }))
  return out
}

// ── 채점 ──
const key = loadKey()
type Verdict = '정답' | '틀림' | '지어냄' | '비움' | '비움(정답)'
function score(f: ReturnType<typeof parsePlanOutput>[number]) {
  const k = key[f.key]
  const fromGuide = !!f.quote && f.quoteInDoc && !bodySq.includes(squash(f.quote))
  let v: Verdict
  if (!f.found) v = k.kind === '없음' ? '비움(정답)' : '비움'
  else if (k.kind === '없음') v = '지어냄'
  else if (!f.quoteInDoc) v = '지어냄'
  else if (f.value && [k.answer, ...(k.accept ?? [])].includes(f.value)) v = '정답'
  else v = '틀림'
  return { key: f.key, kind: k.kind, found: f.found, value: f.value ?? null, quoteInDoc: f.quoteInDoc, fromGuide, problem: f.problem ?? null, v }
}

// ── 실행 ──
const chunks = MODE === 'full' ? [] : chunkText(doc)
const rank = MODE === 'full' ? {} : await rankAll(MODE as Method, SLOTS as any, chunks)
const runs: any[] = []
for (let r = 1; r <= RUNS; r++) {
  const t0 = Date.now()
  let inTok = 0, outTok = 0, calls = 0
  let finds: ReturnType<typeof parsePlanOutput> = []
  const raws: any[] = []
  if (MODE === 'full') {
    const c = await call(buildPlanPrompt(doc), 16000)
    inTok += c.inTok; outTok += c.outTok; calls++
    raws.push(c.text)
    finds = parsePlanOutput(c.text, doc)
  } else {
    const per = await pool(SLOTS as any[], CONC, async s => {
      // 검색 순위대로 상위 TOPK 조각을 문서 순서로 이어 붙여 그 칸 하나만 묻는다
      const top = (rank as any)[s.key].slice(0, TOPK).sort((a: number, b: number) => a - b)
      const ctx = top.map((i: number) => chunks[i]).join('\n…\n')
      const c = await call(buildPlanPrompt(ctx, [s]), 8000)
      return { c, s }
    })
    for (const { c, s } of per) {
      inTok += c.inTok; outTok += c.outTok; calls++
      raws.push({ key: s.key, text: c.text })
      try { finds.push(...parsePlanOutput(c.text, doc, [s])) }
      catch { finds.push({ key: s.key, found: null, quote: null, note: 'JSON 못 읽음', quoteInDoc: false } as any) }
    }
  }
  const ms = Date.now() - t0
  const scored = finds.map(score)
  const count = (pred: (x: ReturnType<typeof score>) => boolean) => scored.filter(pred).length
  const summary = {
    run: r, ms, calls, inTok, outTok,
    정답: count(x => x.v === '정답' || x.v === '비움(정답)'),
    명시_정답: count(x => x.kind === '명시' && x.v === '정답'),
    해석_정답: count(x => x.kind === '해석' && x.v === '정답'),
    틀림: count(x => x.v === '틀림'),
    지어냄: count(x => x.v === '지어냄'),
    비움: count(x => x.v === '비움'),
    값낸칸: count(x => !!x.found),
    근거일치: count(x => !!x.found && x.quoteInDoc),
    가이드에서옴: count(x => x.fromGuide),
  }
  console.log(`[${DOC}·${MODE}] ${r}회 ${(ms / 1000).toFixed(1)}초 · 호출 ${calls} · 토큰 ${inTok}/${outTok} · 정답 ${summary.정답}/30 (명시 ${summary.명시_정답}/16 · 해석 ${summary.해석_정답}/11) · 틀림 ${summary.틀림} · 지어냄 ${summary.지어냄} · 비움 ${summary.비움} · 근거일치 ${summary.근거일치}/${summary.값낸칸} · 가이드에서 ${summary.가이드에서옴}`)
  runs.push({ summary, slots: scored, raws })
}

mkdirSync(join(HERE, 'out'), { recursive: true })
const name = `${DOC}-${MODE}`
// 원문 조각이 들어 있는 raw 는 git 에 안 올라가는 파일로, 채점 결과만 따로
writeFileSync(join(HERE, 'out', `${name}.raw.json`), JSON.stringify({ runs: runs.map(r => r.raws) }, null, 2))
writeFileSync(join(HERE, 'out', `${name}.json`), JSON.stringify({
  doc: DOC, docChars: doc.length, mode: MODE, topK: MODE === 'full' ? null : TOPK, chunks: chunks.length || null,
  model: MODEL, extractPrompt: PROMPT_VERSIONS.extract, at: new Date().toISOString(),
  runs: runs.map(r => ({ ...r.summary, slots: r.slots.map((s: any) => ({ key: s.key, kind: s.kind, v: s.v, value: s.value, quoteInDoc: s.quoteInDoc, fromGuide: s.fromGuide })) })),
}, null, 2))
if (!existsSync(join(HERE, 'out', `${name}.json`))) process.exit(1)
