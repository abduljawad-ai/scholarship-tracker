import { beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  setRunStatusLive: vi.fn(),
  writeReport: vi.fn(),
  runOrchestrator: vi.fn(),
}))

vi.mock('../../scripts/pipeline/publish', () => ({ setRunStatusLive: mocks.setRunStatusLive }))
vi.mock('../../scripts/pipeline/report', () => ({ writeReport: mocks.writeReport }))
vi.mock('../../scripts/pipeline/orchestrator', () => ({ runPipeline: mocks.runOrchestrator }))

const { runPipeline } = await import('../../scripts/pipeline/run')

function result(published: string[], failed: string[]) {
  return {
    summary: {
      status: failed.length > 0 && published.length === 0 ? 'failed' : 'complete',
      published,
      failed,
    },
    report: { published, failed },
  }
}

const options = {
  allowLive: true,
  dryRun: false,
  config: { runStatusPath: '/tmp/run-status.json' },
  now: new Date('2026-12-04T00:00:00Z'),
} as never

describe('runPipeline freshness', () => {
  beforeEach(() => {
    mocks.setRunStatusLive.mockReset()
    mocks.writeReport.mockReset()
    mocks.runOrchestrator.mockReset()
  })

  test('advances after a run that published despite failures', async () => {
    mocks.runOrchestrator.mockResolvedValue(result(['a'], ['b', 'c']))
    await runPipeline(options)
    expect(mocks.setRunStatusLive).toHaveBeenCalledOnce()
  })

  test('does not advance when nothing was published', async () => {
    mocks.runOrchestrator.mockResolvedValue(result([], ['b']))
    await runPipeline(options)
    expect(mocks.setRunStatusLive).not.toHaveBeenCalled()
  })

  test('never advances in a dry run', async () => {
    mocks.runOrchestrator.mockResolvedValue(result(['a'], []))
    await runPipeline({ ...(options as object), dryRun: true } as never)
    expect(mocks.setRunStatusLive).not.toHaveBeenCalled()
  })
})
