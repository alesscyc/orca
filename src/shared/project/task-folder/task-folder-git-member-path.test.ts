import { expect, it } from 'vitest'
import type { TaskFolderMemberCheckout } from './task-folder-types'
import {
  findTaskFolderGitMemberForPath,
  resolveTaskFolderTabGitPaths
} from './task-folder-git-member-path'

const member = (kind: 'git' | 'folder', checkoutPath: string): TaskFolderMemberCheckout => ({
  memberId: checkoutPath,
  displayName: checkoutPath,
  kind,
  sourcePath: checkoutPath,
  checkoutPath,
  relativePath: checkoutPath
})

it('picks the deepest Git member holding a file, across Windows and POSIX spellings', () => {
  const windows = [
    member('git', 'C:\\ws\\task'),
    member('git', 'C:\\ws\\task\\api'),
    member('folder', 'C:\\ws\\task\\api\\docs')
  ]
  expect(findTaskFolderGitMemberForPath(windows, 'c:/ws/task/api/docs/a.md')).toEqual({
    checkoutPath: 'C:\\ws\\task\\api',
    relativePath: 'docs/a.md'
  })
  expect(findTaskFolderGitMemberForPath(windows, 'C:\\ws\\task\\api2\\x.ts')).toEqual({
    checkoutPath: 'C:\\ws\\task',
    relativePath: 'api2/x.ts'
  })
  expect(findTaskFolderGitMemberForPath([member('git', '/ws/task/api')], '/ws/task/web/x.ts')).toBe(
    null
  )
})

it('maps Task-Folder-relative tab paths into the member or anchor checkout Git runs in', () => {
  const workspace = {
    path: 'C:\\ws\\task\\web',
    taskFolderRoot: 'C:\\ws\\task',
    taskFolderMembers: [member('git', 'C:\\ws\\task\\api')]
  }
  expect(
    resolveTaskFolderTabGitPaths(workspace, {
      filePath: 'C:\\ws\\task\\api\\src\\new.ts',
      relativePath: 'api/src/new.ts',
      oldPath: 'api/src/old.ts'
    })
  ).toEqual({
    memberCheckoutPath: 'C:\\ws\\task\\api',
    relativePath: 'src/new.ts',
    oldPath: 'src/old.ts'
  })
  expect(
    resolveTaskFolderTabGitPaths(workspace, {
      filePath: 'C:\\ws\\task\\web\\api\\x.ts',
      relativePath: 'web/api/x.ts'
    })
  ).toEqual({ memberCheckoutPath: null, relativePath: 'api/x.ts' })
  expect(
    resolveTaskFolderTabGitPaths(
      { path: '/plain', taskFolderMembers: [member('git', '/plain/api')] },
      { filePath: '/plain/api/x.ts', relativePath: 'api/x.ts' }
    )
  ).toBeNull()
})
