import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'
import { installRealWorkerThreadChildProcesses } from '../../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { getBlame } from './git-blame-read'

installRealWorkerThreadChildProcesses()

let repo: string

async function git(args: string[]): Promise<string> {
  const { stdout } = await gitExecFileAsync(args, { cwd: repo })
  return stdout.trim()
}

async function commit(author: string, message: string): Promise<string> {
  await git(['add', '-A'])
  await git([
    '-c',
    `user.name=${author}`,
    '-c',
    'user.email=dev@example.invalid',
    '-c',
    'commit.gpgsign=false',
    '-c',
    'core.hooksPath=.git/hooks',
    'commit',
    '-qm',
    message
  ])
  return git(['rev-parse', 'HEAD'])
}

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'orca-git-blame-rev-'))
  await git(['init', '-q'])
})

afterEach(async () => {
  await removeTree(repo)
})

it('blames the file as committed at an older revision, not HEAD', async () => {
  await writeFile(join(repo, 'notes.txt'), 'first\n')
  const first = await commit('Ada', 'add notes')
  await writeFile(join(repo, 'notes.txt'), 'second\n')
  await commit('Grace', 'rewrite notes')

  const result = await getBlame(repo, 'notes.txt', {}, { rev: first })

  expect(result).toMatchObject({
    kind: 'ready',
    headOid: first,
    headText: 'first\n',
    commits: [{ author: 'Ada', summary: 'add notes' }]
  })
})

it('blames a renamed file at its old path in the revision before the rename', async () => {
  await mkdir(join(repo, 'old'))
  await writeFile(join(repo, 'old', 'name.txt'), 'kept\n')
  const before = await commit('Ada', 'add old name')
  await git(['mv', 'old', 'new'])
  await commit('Grace', 'rename')

  const result = await getBlame(repo, 'old/name.txt', {}, { rev: before })

  expect(result).toMatchObject({
    kind: 'ready',
    headText: 'kept\n',
    commits: [{ author: 'Ada', summary: 'add old name' }]
  })
})

it('blames a file whose directory no longer exists in the working tree', async () => {
  await mkdir(join(repo, 'gone', 'deep'), { recursive: true })
  await writeFile(join(repo, 'gone', 'deep', 'file.txt'), 'removed later\n')
  await writeFile(join(repo, 'keep.txt'), 'keep\n')
  const before = await commit('Ada', 'add deep file')
  await rm(join(repo, 'gone'), { recursive: true })
  await commit('Grace', 'delete deep file')

  const result = await getBlame(repo, 'gone/deep/file.txt', {}, { rev: before })

  expect(result).toMatchObject({
    kind: 'ready',
    headText: 'removed later\n',
    commits: [{ author: 'Ada', summary: 'add deep file' }]
  })
})

it('refuses revisions that git would read as options', async () => {
  await writeFile(join(repo, 'notes.txt'), 'first\n')
  await commit('Ada', 'add notes')

  for (const rev of ['--output=pwned', '-n', 'HEAD --all', 'HEAD\0x', 'HEAD\u0085x', '']) {
    await expect(getBlame(repo, 'notes.txt', {}, { rev })).rejects.toThrow(/revision/i)
  }
})
