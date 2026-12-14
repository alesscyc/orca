import { expect, it } from 'vitest'
import type { ProjectMember } from '../project-config-types'
import type { TaskFolderMemberCheckout } from './task-folder-types'
import { resolveEffectiveTaskFolderTarget } from './effective-task-folder-target'

const gitMember = (id: string, extra: Partial<ProjectMember>): ProjectMember => ({
  id,
  displayName: id,
  kind: 'git',
  ...extra
})

it('returns a materialized Task Folder as recorded', () => {
  const members: TaskFolderMemberCheckout[] = [
    {
      memberId: 'web',
      displayName: 'web',
      kind: 'git',
      sourcePath: '/src/web',
      checkoutPath: '/tasks/t1/web',
      relativePath: 'web'
    },
    {
      memberId: 'api',
      displayName: 'api',
      kind: 'git',
      sourcePath: '/src/api',
      checkoutPath: '/tasks/t1/api',
      relativePath: 'api'
    }
  ]
  expect(
    resolveEffectiveTaskFolderTarget({
      workspace: { path: '/tasks/t1/web', taskFolderRoot: '/tasks/t1', taskFolderMembers: members },
      repo: { id: 'web', path: '/src/web', kind: 'git' },
      project: null,
      repos: []
    })
  ).toEqual({ taskFolderRoot: '/tasks/t1', members })
})

it('derives a folder-rooted project root workspace from nested and linked Git members', () => {
  const target = resolveEffectiveTaskFolderTarget({
    workspace: { path: '/work/app', isMainWorktree: true },
    repo: { id: 'anchor', path: '/work/app', kind: 'folder', displayName: 'app' },
    project: {
      members: [
        gitMember('api', { sourcePath: '/work/app/api', sourceHostId: 'local' }),
        gitMember('shared', { repoId: 'shared-repo', displayName: 'shared' }),
        gitMember('remote-only', { sourcePath: '/elsewhere', sourceHostId: 'ssh:box' }),
        gitMember('unbound', { sourcePath: '/unbound' }),
        gitMember('unregistered', { repoId: 'missing-repo' })
      ]
    },
    repos: [
      { id: 'shared-repo', path: '/libs/shared' },
      { id: 'shared-repo', path: '/remote/shared', executionHostId: 'runtime:env' }
    ]
  })
  expect(target).toEqual({
    taskFolderRoot: '/work/app',
    members: [
      {
        memberId: 'anchor',
        displayName: 'app',
        kind: 'folder',
        sourcePath: '/work/app',
        checkoutPath: '/work/app',
        relativePath: ''
      },
      {
        memberId: 'api',
        displayName: 'api',
        kind: 'git',
        sourcePath: '/work/app/api',
        checkoutPath: '/work/app/api',
        relativePath: 'api'
      },
      {
        memberId: 'shared',
        displayName: 'shared',
        kind: 'git',
        sourcePath: '/libs/shared',
        checkoutPath: '/libs/shared',
        relativePath: 'shared',
        repoId: 'shared-repo'
      }
    ]
  })
})

it('derives a git-rooted root workspace with the anchor member at the workspace checkout', () => {
  const target = resolveEffectiveTaskFolderTarget({
    workspace: { path: 'C:/code/web', isMainWorktree: true },
    repo: { id: 'web-repo', path: 'C:\\code\\web', kind: 'git' },
    project: {
      members: [
        gitMember('web', { repoId: 'web-repo' }),
        gitMember('api', { sourcePath: 'C:\\code\\api', sourceHostId: 'local' })
      ]
    },
    repos: [{ id: 'web-repo', path: 'C:\\code\\web' }]
  })
  expect(target?.taskFolderRoot).toBe('C:/code/web')
  expect(target?.members.map((m) => [m.memberId, m.checkoutPath, m.relativePath])).toEqual([
    ['web', 'C:/code/web', ''],
    ['api', 'C:\\code\\api', 'api']
  ])
})

it('does not qualify single-repo, plain-folder, or non-root workspaces', () => {
  const gitRepo = { id: 'r', path: '/r', kind: 'git' as const }
  const folderRepo = { id: 'f', path: '/f', kind: 'folder' as const }
  // Git-rooted project with only the anchor member.
  expect(
    resolveEffectiveTaskFolderTarget({
      workspace: { path: '/r', isMainWorktree: true },
      repo: gitRepo,
      project: { members: [gitMember('r', { repoId: 'r' })] },
      repos: [gitRepo]
    })
  ).toBeNull()
  // Folder project whose members are all plain folders.
  expect(
    resolveEffectiveTaskFolderTarget({
      workspace: { path: '/f', isMainWorktree: true },
      repo: folderRepo,
      project: {
        members: [{ id: 'docs', displayName: 'docs', kind: 'folder', sourcePath: '/f/docs' }]
      },
      repos: []
    })
  ).toBeNull()
  // A linked worktree of a multi-repo project is not its root workspace.
  expect(
    resolveEffectiveTaskFolderTarget({
      workspace: { path: '/worktrees/feature' },
      repo: gitRepo,
      project: {
        members: [
          gitMember('r', { repoId: 'r' }),
          gitMember('api', { sourcePath: '/api', sourceHostId: 'local' })
        ]
      },
      repos: [gitRepo]
    })
  ).toBeNull()
  // A folder workspace instance shares the project folder's path but is not its root workspace.
  expect(
    resolveEffectiveTaskFolderTarget({
      workspace: { path: '/f', isMainWorktree: false },
      repo: folderRepo,
      project: { members: [gitMember('api', { sourcePath: '/f/api', sourceHostId: 'local' })] },
      repos: []
    })
  ).toBeNull()
  // A materialized root without Git members (migrated plain folder workspace).
  expect(
    resolveEffectiveTaskFolderTarget({
      workspace: { path: '/f', taskFolderRoot: '/f' },
      repo: folderRepo,
      project: null,
      repos: []
    })
  ).toBeNull()
})
