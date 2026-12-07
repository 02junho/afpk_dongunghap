/**
 * AI 활용 3번 (11.04 새 방향): 재무설계 결과(Word · PDF) 글에서 질문 틀 30칸의 계획 값을 찾는다.
 * 버전은 judge/prompt.ts 의 PROMPT_VERSIONS.extract.
 *
 * AI 가 하는 일은 "찾아서 그대로 옮겨 적기"뿐이다. 지키는 선:
 *   · 문서에 적힌 글을 그대로 옮긴다 (found). 계산 · 단위 바꾸기 · 상대 시점을 날짜로 바꾸기를 하지 않는다
 *   · 근거 문장(quote)을 문서에서 그대로 따온다. quote 가 문서에 없으면 앱이 "원문에서 찾지 못함"으로 표시한다
 *   · 없거나 애매하면 null. 짐작하지 않는다
 *   · found 를 저장 값(원 · YYYY-MM)으로 바꾸는 건 앱의 규칙(src/lib/plan-values.ts)이 한다
 *   · 설계사가 값마다 원문과 대조해 확인한 것만 저장된다 (자동 반영 없음)
 *   · "해당 없음"은 AI 가 정하지 않는다 — 문서에 없으면 null, 판단은 설계사 (11.05)
 */
import { NON_VALUE, SLOTS, themeOfWeek, type Slot } from '../data/template'
import { planValue } from '../lib/plan-values'

export function buildPlanPrompt(docText: string, slots: Slot[] = SLOTS): string {
  const list = slots.map(s => {
    const form = s.type === 'choice' ? `보기 중 하나: ${s.options!.filter(o => !NON_VALUE.includes(o)).join(' / ')}`
      : s.type === 'date' ? '연 · 월' : s.type === 'text' ? '짧은 한 문장'
      : s.unit === 'krw' ? (s.per === 'month' ? '매달 금액' : s.per === 'year' ? '매년 금액' : '금액') : s.unit === 'age' ? '나이' : s.unit === 'percent' ? '비율(%)' : `숫자${s.suffix ? `(${s.suffix})` : ''}`
    return `- ${s.key} [${themeOfWeek(s.week).label}] ${s.find} (${form})`
  }).join('\n')
  return `당신은 재무설계사를 돕는 보조 도구입니다. 재무 조언과 계산은 하지 않습니다.
아래 <재무설계> 는 설계사가 고객 부부에게 만든 재무설계 결과 문서(Word 또는 PDF)를 글로 옮긴 것입니다. PDF 에서 옮긴 글은 줄바꿈 · 띄어쓰기가 원래와 다를 수 있습니다.

할 일: 아래 항목마다, 문서에 적힌 "이 부부가 정한 계획 값"을 찾아 그대로 옮겨 적으세요.

규칙
1. 문서에 적힌 표기를 그대로 옮깁니다 (예: "3억 원", "2032년 6월", "만 60세", "월 50만원"). 계산하거나 단위를 바꾸지 않습니다.
2. "3년 뒤", "6~7년 안"처럼 상대적이거나 범위인 시점은 날짜로 바꾸지 말고 found 에 문서 표기 그대로 적습니다.
3. 보기가 있는 항목은 문서 내용이 보기 하나에 분명히 해당할 때만 그 보기를 적습니다. 애매하면 null.
4. 항목마다 근거 문장(quote)을 문서에서 한 글자도 바꾸지 말고 따옵니다 (40자 안팎). 근거가 없으면 found 와 quote 모두 null.
5. 문서 안에서 같은 항목의 값이 서로 다르면 found 는 null, note 에 두 값을 적습니다. 짐작하지 않습니다.
6. 지금의 사실(예금 잔액, 지난해 지출)과 앞으로의 계획을 헷갈리지 않습니다. 계획 값만 찾습니다.
7. 문서에 없는 항목은 null 입니다. "해당 없음" · "아직 모름"이라고 적지 않습니다 (그 판단은 설계사가 합니다).

항목
${list}
- _profile [부부] 남편 · 아내 각자의 직업 · 소득 형태 (예: 대기업 직장인 · 프리랜서 디자이너). 문서 표기 그대로 짧은 한 문장. 금액은 문서에 적힌 그대로만

출력은 JSON 배열 하나만. 항목마다 한 줄, 다른 말은 쓰지 않습니다.
[{"key":"t1_buy_year","found":"2032년","quote":"입주 시점(2032년) 4억 8천만 원","note":""}]

<재무설계>
${docText}
</재무설계>`
}

export interface PlanFind {
  key: string
  /** AI 가 문서에서 옮긴 글 (없으면 null) */
  found: string | null
  quote: string | null
  note: string
  /** quote 가 문서 안에 실제로 있는가 (띄어쓰기 무시) */
  quoteInDoc: boolean
  /** 앱 규칙으로 바꾼 저장 값. 못 바꾸면 없음 → 설계사가 채운다 */
  value?: string
  problem?: string
  /**
   * found 가 quote 와 맞는가 — 글자 그대로, 또는 같은 숫자 · 단위 (valueMatchesQuote). 보기 칸은 해당 없음 → undefined. 12.07 실험에서 추가.
   * quoteInDoc 은 "있는 문장을 가져왔나"만 본다. AI 가 근거 문장의 값을 더하거나 바꿔 적으면(40만 + 10만 → "월 50만 원")
   * 근거는 원문에 있으니 통과해 버린다. 프롬프트 규칙 1(그대로 옮긴다)을 코드로 한 번 더 확인한다.
   */
  foundInQuote?: boolean
  /** 값에 단위가 없어 표 머리의 '(단위: …)'를 붙여 읽었을 때 그 단위 (12.07). 설계사가 보도록 problem 에도 적는다 */
  tableUnit?: string
}

const squash = (s: string) => s.replace(/\s+/g, '')

/**
 * 근거 문장 바로 위에 있는 표 단위 '(단위 : 월, 만 원)'를 찾는다 (12.07 실험: "연금저축 50"은 표 머리에만 단위가 있었다).
 * 근거 문장이 들어 있는 줄에서 위로 MAX_UP 줄 안의 가장 가까운 '(단위 …)'. 문단 제목(■ · Ⅰ. · [n단계])을 넘어가면 멈춘다.
 */
const MAX_UP = 40
export function tableUnitFor(docText: string, quote: string): string | null {
  const lines = docText.split('\n')
  const q = squash(quote)
  if (!q) return null
  // 표의 한 행이 여러 줄로 나뉘므로("남편 고객님" / "| 연금저축 50 유지") 문서 전체에서 찾고 시작 위치의 줄을 구한다
  let pos = 0
  const starts = lines.map(l => { const s = pos; pos += squash(l).length; return s })
  const hit = lines.map(squash).join('').indexOf(q)
  if (hit < 0) return null
  let at = 0
  while (at + 1 < starts.length && starts[at + 1] <= hit) at++
  for (let i = at; i >= Math.max(0, at - MAX_UP); i--) {
    const m = lines[i].match(/\(\s*단위\s*[:：]\s*([^)]+)\)/)
    if (m) return m[1].trim()
    if (i < at && /^(■|[ⅠⅡⅢⅣⅤⅥⅦⅧ]\.|\[\d단계)/.test(lines[i].trim())) return null
  }
  return null
}

/**
 * 값이 근거 문장과 맞는가 (12.07). 글자 그대로 있거나, 값의 숫자가 모두 근거 문장의 숫자이고
 * 값의 단위 글자(억 · 천만 · 만 · 원 · % 등)가 근거 문장이나 표 머리 단위에 있으면 맞다고 본다.
 * "월 320만 원" ↔ "월 생활비 320만 원"(말 순서만 다름)은 통과, "월 50만 원" ↔ "월 40만 원을 납입"(더한 값)은 걸린다.
 */
const UNIT_WORDS = ['억', '천만', '백만', '만', '천', '원', '%', '세', '년', '개월', '명']
export function valueMatchesQuote(found: string, quote: string, tableUnit?: string | null): boolean {
  const f = squash(found), q = squash(quote)
  if (q.includes(f)) return true
  const nums = (s: string) => (s.match(/\d[\d,]*(\.\d+)?/g) ?? []).map(x => x.replace(/,/g, ''))
  const fn = nums(f), qn = new Set(nums(q))
  if (!fn.length || !fn.every(n => qn.has(n))) return false
  const where = q + squash(tableUnit ?? '')
  return UNIT_WORDS.filter(u => f.includes(u)).every(u => where.includes(u))
}

/** 단위 없는 숫자 하나("연금저축 50", "50 유지") + 표 단위 → 규칙이 읽을 글("50만원"). 금액 단위가 아니면 null */
export function withTableUnit(found: string, unit: string): string | null {
  const nums = found.match(/\d[\d,]*(\.\d+)?/g)
  if (!nums || nums.length !== 1 || /[억만천원]/.test(found)) return null
  const n = nums[0].replace(/,/g, '')
  const per = /(^|[\s,])월([\s,]|$)/.test(unit) ? '월 ' : /(^|[\s,])(연|년)([\s,]|$)/.test(unit) ? '연 ' : ''
  if (/만\s*원/.test(unit)) return `${per}${n}만원`
  if (/천\s*원/.test(unit)) return `${per}${n}천원`
  if (/^(월,\s*|연,\s*)?원$/.test(unit.replace(/\s/g, ''))) return `${per}${n}원`
  return null
}

/** 부부 기본 정보 (_profile, 11.14). 요약이 재무설계 결과에 이미 있는 사실을 되묻지 않게. 설계사가 확인해 저장한다 */
export function parseProfile(text: string, docText: string): { found: string; quote: string | null; quoteInDoc: boolean } | null {
  const m = text.match(/\[[\s\S]*\]/)
  if (!m) return null
  let arr: unknown
  try { arr = JSON.parse(m[0]) } catch { return null }
  const o = Array.isArray(arr) ? (arr as any[]).find(x => x && x.key === '_profile') : null
  if (!o || typeof o.found !== 'string' || !o.found.trim()) return null
  const quote = typeof o.quote === 'string' && o.quote.trim() ? o.quote.trim().slice(0, 300) : null
  return { found: o.found.trim().slice(0, 200), quote, quoteInDoc: !!quote && squash(docText).includes(squash(quote)) }
}

/** AI 출력 → 칸마다 찾은 값. 틀에 없는 key 는 버린다. 값은 plan-values 규칙으로만 바꾼다 */
export function parsePlanOutput(text: string, docText: string, slots: Slot[] = SLOTS): PlanFind[] {
  const m = text.match(/\[[\s\S]*\]/)
  if (!m) throw new Error(`AI 출력에 목록(JSON)이 없습니다: ${text.slice(0, 120)}`)
  let arr: unknown
  try { arr = JSON.parse(m[0]) } catch { throw new Error('AI 출력의 JSON 을 읽지 못했습니다') }
  if (!Array.isArray(arr)) throw new Error('AI 출력이 배열이 아닙니다')
  const doc = squash(docText)
  const out: PlanFind[] = []
  for (const s of slots) {
    const o = (arr as any[]).find(x => x && x.key === s.key) ?? {}
    // "해당 없음" · "아직 모름"은 AI 가 낼 수 있는 값이 아니다 → 못 찾음으로 본다
    const found = typeof o.found === 'string' && o.found.trim() && !NON_VALUE.includes(o.found.trim()) ? o.found.trim().slice(0, 200) : null
    const quote = typeof o.quote === 'string' && o.quote.trim() ? o.quote.trim().slice(0, 300) : null
    const quoteInDoc = !!quote && doc.includes(squash(quote))
    const f: PlanFind = { key: s.key, found, quote, note: typeof o.note === 'string' ? o.note.slice(0, 200) : '', quoteInDoc }
    if (found) {
      let v = planValue(s, found)
      // 단위 없는 금액은 그대로 거부하되(표 단위가 만 원일 수 있어서), 근거 문장 위 표 머리에 단위가 있으면 그 단위로 읽는다 (12.07)
      if (!v.ok && s.type === 'number' && (s.unit ?? 'krw') === 'krw' && quote) {
        const unit = tableUnitFor(docText, quote)
        const fixed = unit ? withTableUnit(found, unit) : null
        if (unit && fixed) {
          const v2 = planValue(s, fixed)
          if (v2.ok) { v = v2; f.tableUnit = unit }
        }
      }
      if (v.ok) f.value = v.value
      else f.problem = v.error
      if (f.tableUnit) f.problem = `표 머리 단위(${f.tableUnit})를 붙여 읽음`
      // 보기 칸은 AI 가 보기 이름으로 바꿔 적으므로 글자 대조를 하지 않는다
      if (s.type !== 'choice' && quote) {
        f.foundInQuote = valueMatchesQuote(found, quote, tableUnitFor(docText, quote))
        if (!f.foundInQuote) f.problem = f.problem ? `${f.problem} · 값이 근거 문장에 그대로 없음(계산했거나 바꾼 값일 수 있음)` : '값이 근거 문장에 그대로 없음(계산했거나 바꾼 값일 수 있음)'
      }
      if (!quoteInDoc) f.problem = f.problem ? `${f.problem} · 원문에서 근거를 찾지 못함` : '원문에서 근거를 찾지 못함'
    }
    out.push(f)
  }
  return out
}
