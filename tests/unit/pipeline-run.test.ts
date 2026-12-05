import { beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  setRunStatusLive: vi.fn(),
  writeReport: vi.fn(),
  runOrchestrator: vi.fn(),
  commitRunStatus: vi.fn(),
}))

vi.mock('../../scripts/pipeline/publish', () => ({ setRunStatusLive: mocks.setRunStatusLive }))
vi.mock('../../scripts/pipeline/report', () => ({ writeReport: mocks.writeReport }))
vi.mock('../../scripts/pipeline/orchestrator', () => ({ runPipeline: mocks.runOrchestrator }))
vi.mock('../../scripts/pipeline/commit', () => ({
  createCommitQueue: () => ({ commitRunStatus: mocks.commitRunStatus }),
}))

const { runPipeline } = await import('../../scripts/pipeline/run')

function result(published: string[], failed: string[]) {
  return {
    summary: {
      runId: 'run-1',
      status: failed.length > 0 && published.length === 0 ? 'failed' : 'complete',
      published,
      failed,
      warnings: [],
    },
    report: { published, failed, warnings: [] },
  }
}

const options = {
  allowLive: true,
  dryRun: false,
  commit: true,
  push: false,
  config: { runStatusPath: '/tmp/run-status.json', statePath: '/tmp/state.json' },
  now: new Date('2026-12-04T00:00:00Z'),
} as never

describe('runPipeline freshness', () => {
  beforeEach(() => {
    mocks.setRunStatusLive.mockReset()
    mocks.writeReport.mockReset()
    mocks.runOrchestrator.mockReset()
    mocks.commitRunStatus.mockReset()
    mocks.commitRunStatus.mockResolvedValue({ sha: null, error: null })
  })

  test('advances and commits after a run that published despite failures', async () => {
    mocks.runOrchestrator.mockResolvedValue(result(['a'], ['b', 'c']))
    await runPipeline(options)
    expect(mocks.setRunStatusLive).toHaveBeenCalledOnce()
    expect(mocks.commitRunStatus).toHaveBeenCalledOnce()
    expect(mocks.commitRunStatus).toHaveBeenCalledWith({
      runId: 'run-1',
      statePath: '/tmp/state.json',
      runStatusPath: '/tmp/run-status.json',
    })
  })

  test('does not advance freshness when nothing was published, but records state', async () => {
    mocks.runOrchestrator.mockResolvedValue(result([], ['b']))
    await runPipeline(options)
    expect(mocks.setRunStatusLive).not.toHaveBeenCalled()
    expect(mocks.commitRunStatus).toHaveBeenCalledOnce()
    expect(mocks.commitRunStatus).toHaveBeenCalledWith({
      runId: 'run-1',
      statePath: '/tmp/state.json',
      runStatusPath: undefined,
    })
  })

  test('never advances in a dry run', async () => {
    mocks.runOrchestrator.mockResolvedValue(result(['a'], []))
    await runPipeline({ ...(options as object), dryRun: true } as never)
    expect(mocks.setRunStatusLive).not.toHaveBeenCalled()
    expect(mocks.commitRunStatus).not.toHaveBeenCalled()
  })

  test('does not commit when commits are disabled', async () => {
    mocks.runOrchestrator.mockResolvedValue(result(['a'], []))
    await runPipeline({ ...(options as object), commit: false } as never)
    expect(mocks.setRunStatusLive).toHaveBeenCalledOnce()
    expect(mocks.commitRunStatus).not.toHaveBeenCalled()
  })
})
