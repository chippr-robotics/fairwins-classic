#!/usr/bin/env node
/**
 * The built bundle must not carry a VITE_ variable the app never reads (backlog B-086).
 *
 * Vite replaces `import.meta.env.VITE_X` with that one value. A computed or whole-object read
 * cannot be replaced that way, so Vite inlines the ENTIRE env object — every VITE_ name and value
 * in the build environment and in `.env*`. This checks the artifact itself: build with a canary
 * variable nothing reads, then require that its value is in no output file.
 *
 *   VITE_BUILD_ENV_CANARY=<value>  nothing in the app reads this; it MUST NOT appear
 *   VITE_RELAYER_URL=<url>         the app reads this and ships it verbatim; it MUST appear
 *
 * The second is the control: without it a build that never saw the environment at all would pass.
 * Both must be set for the build AND for this script, so a forgotten variable fails, not passes.
 *
 * Usage: node scripts/build/check-env-canary.mjs [distDir]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const CANARY_VAR = 'VITE_BUILD_ENV_CANARY'
const CONTROL_VAR = 'VITE_RELAYER_URL'

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

const dist = resolve(process.argv[2] || join(fileURLToPath(import.meta.url), '../../../dist'))
const canary = process.env[CANARY_VAR]
const control = process.env[CONTROL_VAR]

function fail(message) {
  console.error(`check-env-canary: FAIL - ${message}`)
  process.exit(1)
}

// Short values could occur in a bundle by chance, which would make both answers meaningless.
for (const [name, value] of [[CANARY_VAR, canary], [CONTROL_VAR, control]]) {
  if (!value || value.length < 12) fail(`${name} must be set (12+ characters) for the build and for this check`)
}

let all
try {
  all = files(dist)
} catch (error) {
  fail(`cannot read ${dist}: ${error.message}`)
}
if (all.length === 0) fail(`${dist} is empty`)

const holding = (value) => all.filter((path) => readFileSync(path).includes(value))

const leaked = holding(canary)
if (leaked.length > 0) {
  fail(
    `${CANARY_VAR}, which the app never reads, is in ${leaked.length} output file(s):\n` +
      leaked.map((path) => `  ${path}`).join('\n') +
      '\nSomething reads `import.meta.env` by a computed key or as a whole object, so every VITE_ ' +
      'variable in the build environment is being published. Use static reads (import.meta.env.VITE_X).'
  )
}
if (holding(control).length === 0) {
  fail(
    `the control value of ${CONTROL_VAR} is in no output file, so this run proves nothing: either ` +
      'the build did not receive these variables, or the app no longer reads the control variable.'
  )
}
console.log(`check-env-canary: OK - ${all.length} files, canary absent, control present`)
