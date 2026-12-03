import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { runEval } from '../../scripts/pipeline/eval'

const ROOT = process.cwd()

function copyRepo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'pipeline-eval-'))
  cpSync(path.join(ROOT, 'pipeline'), path.join(root, 'pipeline'), { recursive: true })
  cpSync(path.join(ROOT, 'src/data'), path.join(root, 'src/data'), { recursive: true })
  return root
}

function fixture(root: string, name: string): string {
  return path.join(root, 'pipeline/fixtures', name)
}

test('the committed fixtures all pass', async () => {
  const result = await runEval(ROOT)

  expect(result.failed).toEqual([])
  expect(result.passed).toBe(10)
})

test('a malformed date fails the case', async () => {
  const root = copyRepo()
  const file = fixture(root, 'chevening.extraction.json')
  const raw = JSON.parse(readFileSync(file, 'utf8')) as {
    cycles: Array<{ dates: { deadline: string } }>
  }
  raw.cycles[0]!.dates.deadline = '03/11/2027'
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`)

  const result = await runEval(root)

  expect(result.failed).toContain('chevening-program')
})

test('invalid extraction JSON fails the case', async () => {
  const root = copyRepo()
  writeFileSync(fixture(root, 'daad.extraction.json'), '{ not json')

  const result = await runEval(root)

  expect(result.failed).toContain('daad-provisional')
})

test('a missing program file fails the case instead of throwing', async () => {
  const root = copyRepo()
  const cases = JSON.parse(readFileSync(fixture(root, 'cases.json'), 'utf8')) as {
    cases: Array<{ id: string; programId?: string }>
  }
  const target = cases.cases.find((entry) => entry.id === 'chevening-program')
  target!.programId = 'does-not-exist'
  writeFileSync(fixture(root, 'cases.json'), `${JSON.stringify(cases, null, 2)}\n`)

  const result = await runEval(root)

  expect(result.failed).toContain('chevening-program')
})
test('a deadline whose quote is no longer on the page fails the case', async () => {
  const root = copyRepo()
  const file = fixture(root, 'research-two-cycles.html')
  const html = readFileSync(file, 'utf8')
  writeFileSync(
    file,
    html.replace('Applications close on 15 January 2028.', 'Applications close later that year.'),
  )

  const result = await runEval(root)

  expect(result.failed).toContain('research-two-cycles')
})
