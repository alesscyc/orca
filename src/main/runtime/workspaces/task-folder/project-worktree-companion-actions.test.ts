import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import { partialRuntimeStore } from '../../construction/test-context/runtime-store-partial-fixture'
import {
  commitCompanionMember,
  getCompanionFileDiff,
  pushCompanionMember
} from './project-worktree-companion-actions'

const tempDirs: string[] = []

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
    cwd,
    stdio: 'ignore'
  })
}

function gitOutput(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' })
}

function companionStore(root: string, checkoutPath = root) {
  const meta: WorktreeMeta = {
    displayName: 'task',
    comment: '',
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    isArchived: false,
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    lastActivityAt: 1,
    taskFolderRoot: root,
    taskFolderMembers: [
      {
        memberId: 'web',
        displayName: 'web',
        kind: 'git',
        sourcePath: checkoutPath,
        checkoutPath,
        relativePath: 'web'
      }
    ]
  }
  const repo = { id: 'web', path: root, displayName: 'web', badgeColor: 'blue', addedAt: 1 }
  return partialRuntimeStore({
    getRepos: () => [repo],
    getWorktreeMetaForHost: (worktreeId) => (worktreeId === 'task-ws' ? meta : undefined)
  })
}

function diffHeaders(diff: string): string[] {
  return diff.split('\n').filter((line) => line.startsWith('diff --git '))
}

it('diffs a bracketed path literally instead of as a glob', async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'orca-companion-diff-')))
  tempDirs.push(root)
  const pagesDir = path.join(root, 'pages')
  await fs.mkdir(pagesDir)
  git(root, 'init', '-q', '-b', 'main')
  // `pages/[id].tsx` as a glob also matches these single-character siblings.
  const files = ['[id].tsx', 'i.tsx', 'd.tsx']
  for (const name of files) {
    await fs.writeFile(path.join(pagesDir, name), 'base\n')
  }
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'init')
  for (const name of files) {
    await fs.writeFile(path.join(pagesDir, name), 'staged\n')
  }
  git(root, 'add', '.')
  for (const name of files) {
    await fs.writeFile(path.join(pagesDir, name), 'unstaged\n')
  }

  const { diff } = await getCompanionFileDiff({
    store: companionStore(root),
    worktreeId: 'task-ws',
    memberRootPath: root,
    filePath: 'pages/[id].tsx'
  })

  const [staged = '', unstaged = ''] = diff.split('=== Unstaged (not in commit) ===')
  const expectedHeader = 'diff --git a/pages/[id].tsx b/pages/[id].tsx'
  expect(diffHeaders(staged)).toEqual([expectedHeader])
  expect(diffHeaders(unstaged)).toEqual([expectedHeader])
  expect(staged).toContain('+staged')
  expect(unstaged).toContain('+unstaged')
})

// Windows treats a backslash as a separator, so a literal-backslash name cannot exist there.
it.skipIf(process.platform === 'win32')(
  'diffs a POSIX file name containing a literal backslash',
  async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'orca-companion-diff-')))
    tempDirs.push(root)
    git(root, 'init', '-q', '-b', 'main')
    const literalName = 'docs\\guide.ts'
    await fs.writeFile(path.join(root, literalName), 'one\ntwo\n')

    const { diff } = await getCompanionFileDiff({
      store: companionStore(root),
      worktreeId: 'task-ws',
      memberRootPath: root,
      filePath: literalName,
      untracked: true
    })

    expect(diff).toContain(`+++ b/${literalName}`)
    expect(diff).toContain('+one')
  }
)

it.each([
  { name: 'a branch no other ref shares', tag: null },
  // `rev-parse --abbrev-ref HEAD` prints `heads/release` here.
  { name: 'a branch a tag shares its name with', tag: 'release' }
])('pushes $name to the remote branch of the same name', async ({ tag }) => {
  const parent = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'orca-companion-push-')))
  tempDirs.push(parent)
  const remote = path.join(parent, 'remote.git')
  const root = path.join(parent, 'web')
  git(parent, 'init', '-q', '--bare', remote)
  git(parent, 'init', '-q', '-b', 'release', root)
  git(root, 'commit', '-q', '--allow-empty', '-m', 'init')
  git(root, 'remote', 'add', 'origin', remote)
  if (tag) {
    git(root, 'tag', tag)
  }

  const result = await pushCompanionMember({
    store: companionStore(root),
    worktreeId: 'task-ws',
    memberRootPath: root
  })

  expect(result.branch).toBe('release')
  expect(gitOutput(remote, 'for-each-ref', '--format=%(refname)', 'refs/heads/')).toBe(
    'refs/heads/release\n'
  )
  expect(gitOutput(root, 'rev-parse', '--symbolic-full-name', 'release@{upstream}')).toBe(
    'refs/remotes/origin/release\n'
  )
})

it('refuses a member checkout replaced by a symlink or stripped of its .git', async () => {
  const parent = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'orca-companion-auth-')))
  tempDirs.push(parent)
  const task = path.join(parent, 'task')
  const outside = path.join(parent, 'outside')
  for (const repo of [task, outside]) {
    git(parent, 'init', '-q', '-b', 'main', repo)
    await fs.writeFile(path.join(repo, 'a.txt'), 'a\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-qm', 'init')
    await fs.writeFile(path.join(repo, 'a.txt'), 'changed\n')
  }
  const member = path.join(task, 'api')
  const commit = () =>
    commitCompanionMember({
      store: companionStore(task, member),
      worktreeId: 'task-ws',
      memberRootPath: member,
      message: 'x'
    })

  await fs.symlink(outside, member, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(commit()).rejects.toThrow('Access denied')
  await fs.rm(member)
  // Without its own .git, Git would walk up and commit to the enclosing repository instead.
  await fs.mkdir(member)
  await expect(commit()).rejects.toThrow('Access denied')
  await expect(
    getCompanionFileDiff({
      store: companionStore(task, member),
      worktreeId: 'task-ws',
      memberRootPath: member,
      filePath: 'a.txt'
    })
  ).rejects.toThrow('Access denied')

  expect(gitOutput(task, 'rev-list', '--count', 'HEAD')).toBe('1\n')
  expect(gitOutput(outside, 'rev-list', '--count', 'HEAD')).toBe('1\n')
})
