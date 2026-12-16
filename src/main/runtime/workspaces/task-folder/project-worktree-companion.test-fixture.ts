import { execFileSync } from 'node:child_process'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import { partialRuntimeStore } from '../../construction/test-context/runtime-store-partial-fixture'

export function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'protocol.file.allow=always', ...args],
    { cwd, encoding: 'utf8', stdio: 'pipe' }
  )
}

// A task workspace `task-ws` whose single git member `web` is checked out at `checkoutPath` (default `root`).
export function companionStore(root: string, checkoutPath = root) {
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
