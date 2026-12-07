# 돈궁합

부부 재무설계 점검 PWA. 팀 부부(富富)의 세계 — AFPK 영 플래너 챌린지 2026 별도 제출물.

> 재무설계사가 세운 계획이 부부 두 사람의 지금 목표와 맞는지, 6주 동안 매주 한 주제씩 따로 묻고
> 달라진 곳만 설계사에게 알려 준다. **앱은 듣고, 설계사가 말한다.**

- 배포: https://afpk-dongunghap.vercel.app (부부 `/c/join` · 설계사 `/p/couples`, 둘 다 입장 코드가 있어야 들어갈 수 있다)
- 결과: 2026.11.16 제출, 수상하지 못함 (12.7 발표)

## 어떻게 돌아가나

1. 설계사가 재무설계 결과(Word·PDF)를 올리면 AI가 질문 30칸의 계획 값을 찾는다. 문서 표기 그대로 옮기고 근거 문장을 붙이며, 설계사가 원문과 대조해 확인한 칸만 저장된다.
2. 정기 점검일 6주 전부터 매주 한 주제(주택·출산/육아·노후·보험·부채·투자)의 5문항이 부부 폰에 간다.
   계획 값은 보여 주지 않는다. 숫자 칸이나 보기로 답하고, 모든 칸에 '아직 모름 · 해당 없음', 보기에 없으면 '말로 적기'.
3. 답이 계획과 다르면 🔴, 같으면 🟢, 읽을 수 없으면 🟡. 고른 답과 숫자는 규칙으로, 말로 적은 답만 AI가 본다.
4. 🔴 건은 AI가 두 줄로 요약한다 — 계획과 두 분 답이 어떻게 다른지, 그 목표가 바뀌면 함께 흔들리는 계획.
5. 설계사는 처리 대기에서 확인하고, 상담에서 합의한 값을 새 계획 값으로 남긴다(덮어쓰지 않고 새 버전).

부부 화면에는 판정도 상대 답도 보이지 않는다. 화면이 아니라 Supabase RLS 로 막는다.
AI 는 계산·재무 조언·계획 자동 반영을 하지 않는다.

## 숫자

- 말로 적은 답 판별 (규칙을 고친 뒤 새로 쓴 10건, 답 20개): AI 70%, 단어 겹침 비교 25% — [docs/05](docs/05_평가기록.md)
- 계획 값 찾기 (예시 재무설계 보고서 PDF, 3회): 문서에 없는 값을 지어낸 칸 0, 근거 문장은 모두 문서에 있음
- 자동 테스트 101건 · 실제 DB 종단 시험 30단계 (`npm run e2e`)

## 구조

```
src/data/template.ts   질문 틀 6주제 × 5문항
src/judge/             판별. 고른 답·숫자는 deterministic.ts, 말로 적기만 LLM
src/lib/plan-values.ts AI가 찾은 계획 값을 원 단위·날짜로 바꾸는 규칙
src/lib/pdf-text.ts    재무설계 결과 PDF → 글 (docx-text.ts 는 Word)
src/engine/            제도 계산 (순수 TS, AI 없음)
src/pages/             couple(/c/*) 폰 · planner(/p/*) 노트북
api/judge.ts           LLM 을 부르는 유일한 서버 함수 (판별 · 요약 · 계획 값 찾기)
api/planner.ts         설계사 API · api/_cycle.ts 6주 사이클 · api/cycle.ts 예약 실행 · api/push.ts 폰 알림
supabase/              schema.sql → rls.sql → seed.sql, 이후 변경은 patch-*.sql
eval/                  golden.jsonl + run.ts → 혼동행렬
scripts/e2e-live.mts   실제 DB 종단 시험
```

## 실행

```bash
npm i
npm test                      # 101건
npm run dev                   # http://localhost:5173 → /c/join (폰) · /p/couples (설계사)
npm run ping                  # LLM 연결 확인. eval 전에 먼저
npm run eval                  # LLM_API_KEY 없으면 mock
npm run e2e                   # 실제 DB 종단 시험 (.env 필요). 끝나면 테스트 부부를 지운다
npx tsc --noEmit
```

Supabase env 를 비우고 `npm run dev` 하면 예시 데이터로 돈다.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/24_앱설계_최종.md](docs/24_앱설계_최종.md) | 최종 앱 설계 |
| [docs/20_질문틀_6테마30문항.md](docs/20_질문틀_6테마30문항.md) | 질문 틀 30칸 |
| [docs/21_새방향_6주사이클.md](docs/21_새방향_6주사이클.md) | 6주 사이클 |
| [docs/23_목표질문_다시설계.md](docs/23_목표질문_다시설계.md) | 계획 값을 보여 주지 않는 목표 질문 |
| [docs/02_AI활용범위.md](docs/02_AI활용범위.md) | AI 가 하는 일 · 안 하는 일 |
| [docs/05_평가기록.md](docs/05_평가기록.md) | 프롬프트 버전별 실측 |

00~19 번 문서는 대부분 첫 설계(엑셀 → 질문 카드, 3자 비교) 때 기록이다.

## 규칙

- 제도 수치는 `src/engine/programs.ts`에만. 출처 URL과 확인일 필수.
- 프롬프트를 고치면 `PROMPT_VERSIONS`의 해당 축을 올리고 CHANGELOG 한 줄.
- 계획 값은 덮어쓰지 않는다. 항상 새 버전 (DB 트리거가 막는다).
- LLM 키는 `VITE_` 접두사 금지. 브라우저로 가면 안 된다.
- 모호한 답변은 추측하지 않는다. 🟡 + 설계사 확인.
- 부부 화면에 판정·상대 답을 보여 주지 않는다.
