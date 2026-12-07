// PDF → 글: 앱과 같은 코드(pdfToText)로
import { readFileSync, writeFileSync } from 'node:fs'
import { pdfToText } from '../../src/lib/pdf-text'
const [src, out] = process.argv.slice(2)
const b = readFileSync(src)
const { text, truncated } = await pdfToText(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
writeFileSync(out, text)
console.log({ 글자: text.length, 잘림: truncated })
