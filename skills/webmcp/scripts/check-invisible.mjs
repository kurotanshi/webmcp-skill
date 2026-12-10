#!/usr/bin/env node
// Fails when files contain invisible characters that can hide text from a human reviewer
// while a model still reads it: the soft hyphen, the combining grapheme joiner, zero-width
// characters, bidi controls (including the Arabic letter mark), word joiners, a BOM inside
// a file, and Unicode tag characters.
// Usage: node check-invisible.mjs <file-or-directory> [...]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const INVISIBLE = /[\u00AD\u034F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build'])
const TEXT_FILE = /\.(m?[jt]sx?|vue|svelte|astro|json|html?|md)$/

function* walk(path) {
  const stat = statSync(path)
  if (stat.isFile()) return yield path
  for (const name of readdirSync(path)) {
    if (SKIP_DIRS.has(name)) continue
    const child = join(path, name)
    if (statSync(child).isDirectory()) yield* walk(child)
    else if (TEXT_FILE.test(name)) yield child
  }
}

const targets = process.argv.slice(2)
if (!targets.length) {
  console.error('Usage: node check-invisible.mjs <file-or-directory> [...]')
  process.exit(2)
}

let found = 0
for (const target of targets) {
  for (const file of walk(target)) {
    const lines = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split('\n')
    lines.forEach((line, i) => {
      const match = INVISIBLE.exec(line)
      if (!match) return
      found++
      const code = match[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')
      console.log(`${file}:${i + 1}:${match.index + 1} U+${code}`)
    })
  }
}

if (found) {
  console.error(`${found} line(s) contain invisible characters.`)
  process.exit(1)
}
console.log('No invisible characters found.')
