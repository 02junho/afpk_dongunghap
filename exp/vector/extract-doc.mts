// 제출본 docx → 앱과 같은 코드(docxToText)로 글 → 부록 앞까지만 본문으로 저장 (data/ 는 git 에 안 올라감)
import { readFileSync, writeFileSync } from 'node:fs'
import { docxToText } from '../../src/lib/docx-text'
const [src, out] = process.argv.slice(2)
const buf = readFileSync(src)
const { text, truncated } = await docxToText(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
const cut = text.indexOf('AI 활용 기술서')
const body = cut > 0 ? text.slice(0, cut).trim() : text
writeFileSync(out, body)
console.log({ 전체: text.length, 잘림: truncated, 본문: body.length, 부록시작: cut })
