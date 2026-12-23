import { describe, expect, test } from 'vitest'
import { createCommitQueue } from '../../scripts/pipeline/commit'

function recordingRunner(sha = 'abc123') {
  const calls: string[][] = []
  return {
    calls,
    runner: {
      run: (args: string[]) => {
        calls.push(args)
        return args[0] === 'rev-parse' ? sha : ''
      },
    },
  }
}

describe('createCommitQueue', () => {
  test('serializes two commits and includes the state file when asked', async () => {
    const { calls, runner } = recordingRunner()
    const queue = createCommitQueue({
      cwd: '/repo',
      branch: 'main',
      push: false,
      dryRun: false,
      runner,
    })

    await Promise.all([
      queue.commitScholarship({
        programId: 'a',
        title: 'A',
        researchPath: 'pipeline/research/a.json',
        statePath: 'pipeline/state.json',
      }),
      queue.commitScholarship({
        programId: 'b',
        title: 'B',
        researchPath: 'pipeline/research/b.json',
        statePath: 'pipeline/state.json',
      }),
    ])

    const commits = calls.filter((call) => call[0] === 'commit')
    expect(commits).toHaveLength(2)
    const firstAdd = calls[0]!
    expect(firstAdd).toContain('src/data/programs/a.json')
    expect(firstAdd).toContain('pipeline/state.json')
    const secondAdd = calls[3]!
    expect(secondAdd).toContain('src/data/programs/b.json')
    // The second commit's add waits until the first commit finished.
    const firstCommitAt = calls.findIndex((call) => call[0] === 'commit')
    const secondAddAt = calls.findIndex(
      (call, index) => index > firstCommitAt && call[0] === 'add',
    )
    expect(secondAddAt).toBeGreaterThan(firstCommitAt)
  })

  test('never commits in a dry run', async () => {
    const { calls, runner } = recordingRunner()
    const queue = createCommitQueue({
      cwd: '/repo',
      branch: 'main',
      push: false,
      dryRun: true,
      runner,
    })

    const result = await queue.commitScholarship({
      programId: 'a',
      title: 'A',
      researchPath: 'pipeline/research/a.json',
    })

    expect(result.sha).toBeNull()
    expect(result.error).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('a failed commit returns the error and does not throw', async () => {
    const queue = createCommitQueue({
      cwd: '/repo',
      branch: 'main',
      push: false,
      dryRun: false,
      runner: {
        run: (args) => {
          if (args[0] === 'commit') throw new Error('nothing to commit')
          return ''
        },
      },
    })

    const result = await queue.commitScholarship({
      programId: 'a',
      title: 'A',
      researchPath: 'pipeline/research/a.json',
    })

    expect(result.sha).toBeNull()
    expect(result.error).toContain('nothing to commit')
  })

  test('commitRunStatus commits the freshness file and state, then pushes', async () => {
    const { calls, runner } = recordingRunner('run-sha')
    const queue = createCommitQueue({
      cwd: '/repo',
      branch: 'main',
      push: true,
      dryRun: false,
      runner,
    })

    const result = await queue.commitRunStatus({
      runId: 'r1',
      statePath: 'pipeline/state.json',
      runStatusPath: 'src/data/run-status.json',
    })

    expect(result.sha).toBe('run-sha')
    const add = calls.find((call) => call[0] === 'add')!
    expect(add).toContain('pipeline/state.json')
    expect(add).toContain('src/data/run-status.json')
    const commit = calls.find((call) => call[0] === 'commit')!
    expect(commit[2]).toContain('data: record run r1')
    expect(calls.some((call) => call[0] === 'push')).toBe(true)
  })

  test('commitRunStatus with no paths does nothing', async () => {
    const { calls, runner } = recordingRunner()
    const queue = createCommitQueue({
      cwd: '/repo',
      branch: 'main',
      push: false,
      dryRun: false,
      runner,
    })

    const result = await queue.commitRunStatus({ runId: 'r1' })

    expect(result).toEqual({ sha: null, error: null })
    expect(calls).toHaveLength(0)
  })

  test('data commits carry no Cloudflare Pages skip directive', async () => {
    const { calls, runner } = recordingRunner()
    const queue = createCommitQueue({
      cwd: '/repo',
      branch: 'main',
      push: false,
      dryRun: false,
      runner,
    })

    await queue.commitScholarship({
      programId: 'a',
      title: 'A',
      researchPath: 'pipeline/research/a.json',
    })
    await queue.commitRunStatus({
      runId: 'r1',
      statePath: 'pipeline/state.json',
      runStatusPath: 'src/data/run-status.json',
    })

    const messages = calls
      .filter((call) => call[0] === 'commit')
      .map((call) => call[2] ?? '')
    expect(messages).toHaveLength(2)
    for (const message of messages) {
      expect(message).not.toMatch(/\[(CI[ -]?Skip|Skip[ -]?CI|CF-Pages-Skip)\]/i)
    }
    expect(messages[0]).toContain('data(a): refresh A')
    expect(messages[1]).toContain('data: record run r1')
  })

  test('pushes with a rebase and retries the backoff', async () => {
    const calls: string[][] = []
    let pushes = 0
    const sleeps: number[] = []
    const queue = createCommitQueue({
      cwd: '/repo',
      branch: 'main',
      push: true,
      dryRun: false,
      pushEvery: 1,
      runner: {
        run: (args) => {
          calls.push(args)
          if (args[0] === 'push') {
            pushes += 1
            if (pushes < 3) throw new Error('rejected')
          }
          return args[0] === 'rev-parse' ? 'sha' : ''
        },
      },
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })

    const result = await queue.commitScholarship({
      programId: 'a',
      title: 'A',
      researchPath: 'pipeline/research/a.json',
    })

    expect(result.error).toBeNull()
    expect(pushes).toBe(3)
    expect(sleeps).toEqual([1_000, 2_000])
    expect(calls.some((call) => call[0] === 'pull')).toBe(true)
  })
})