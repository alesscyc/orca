import { expect, it } from 'vitest'
import { resolveTaskFolderTabGitPaths } from '../../../../../../shared/project/task-folder/task-folder-git-member-path'
import type { TaskFolderMemberCheckout } from '../../../../../../shared/project/task-folder/task-folder-types'
import { normalizeRuntimePathForComparison } from '../../../../../../shared/file-access/cross-platform-path'
import { joinGitFilePath } from '@/lib/path'
import { taskFolderMemberEntries } from './task-folder-member-entries'

const gitMember = (checkoutPath: string): TaskFolderMemberCheckout => ({
  memberId: checkoutPath,
  displayName: checkoutPath,
  kind: 'git',
  sourcePath: checkoutPath,
  checkoutPath,
  relativePath: checkoutPath
})

const change = {
  path: 'package.json',
  indexStatus: '.',
  worktreeStatus: 'M',
  staged: false,
  unstaged: true,
  untracked: false
}

it.each([
  { root: '/work/app', repos: ['/work/app/shared', '/work/shared', '/libs/shared'] },
  {
    root: 'C:\\work\\app',
    repos: ['C:\\work\\app\\ui', 'D:\\ui', 'E:\\ui', '\\\\box\\share\\ui', '//box/other/ui']
  }
])(
  'opens each same-named file under $root at its real path and diffs it in its own repo',
  ({ root, repos }) => {
    const members = [gitMember(root), ...repos.map(gitMember)]
    const tabs = repos.map((rootPath) => {
      const { basePath, entries } = taskFolderMemberEntries({
        taskFolderRoot: root,
        repo: { rootPath, changes: [change] }
      })
      const relativePath = entries[0].entry.path
      return { relativePath, filePath: joinGitFilePath(basePath, relativePath) }
    })

    expect(tabs.map((tab) => normalizeRuntimePathForComparison(tab.filePath))).toEqual(
      repos.map((rootPath) => normalizeRuntimePathForComparison(`${rootPath}/package.json`))
    )
    expect(
      tabs.map((tab) =>
        resolveTaskFolderTabGitPaths(
          { path: root, taskFolderMembers: members, taskFolderRoot: root },
          tab
        )
      )
    ).toEqual(
      repos.map((rootPath) => ({ memberCheckoutPath: rootPath, relativePath: 'package.json' }))
    )
  }
)

it('never lists a repo outside the root under a path a repo inside it uses', () => {
  const relativePathOf = (rootPath: string): string =>
    taskFolderMemberEntries({ taskFolderRoot: '/work/app', repo: { rootPath, changes: [change] } })
      .entries[0].entry.path

  expect(relativePathOf('/work/app/shared')).toBe('shared/package.json')
  expect(relativePathOf('/work/shared')).toBe('work/shared/package.json')
})
