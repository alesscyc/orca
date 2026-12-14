import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type { MultiRepoRepositoryStatus } from '../../../../../../shared/project/source-control/multi-repo-source-control-types'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'
import { makeOpenFile } from '@/store/slices/editor/types/open-file.test-fixture'
import { TaskFolderRepoCard } from './TaskFolderRepoCard'

const LONG_GIT_ERROR =
  "fatal: detected dubious ownership in repository at '/home/dev/workspaces/acme_platform/services/billing_reconciliation_worker_repository'"

const repo: MultiRepoRepositoryStatus = {
  rootPath: '/home/dev/workspaces/acme_platform/services/billing_reconciliation_worker',
  relativePath: 'services/billing_reconciliation_worker',
  displayName: 'billing_reconciliation_worker',
  branch: null,
  upstream: null,
  ahead: 0,
  behind: 0,
  changes: [],
  error: LONG_GIT_ERROR
}

const route: TaskFolderSourceControlRoute = {
  target: { kind: 'local' },
  worktreeId: 'task-folder-1',
  hostId: null
}

// A failed multi-repo git status quotes an absolute repository path; it must wrap in the narrow card.
export const longGitErrorScenario = defineFixture({
  width: 320,
  render: () => (
    <TaskFolderRepoCard
      route={route}
      taskFolderRoot="/home/dev/workspaces/acme_platform"
      anchorCheckoutPath=""
      isMac={false}
      repo={repo}
      showIncludeToggle={false}
      included
      onToggleInclude={() => {}}
      defaultExpanded
      pushDisabled
      onPushAndPr={() => {}}
    />
  )
})

const TASK_ROOT = '/home/dev/workspaces/demo-task'

const dirtyRepo: MultiRepoRepositoryStatus = {
  rootPath: `${TASK_ROOT}/acme-api`,
  relativePath: 'acme-api',
  displayName: 'acme-api',
  branch: 'feat/demo-sync',
  upstream: null,
  ahead: 0,
  behind: 0,
  changes: [
    {
      path: 'src/index.ts',
      indexStatus: 'M',
      worktreeStatus: 'M',
      staged: true,
      unstaged: true,
      untracked: false
    },
    {
      path: 'src/routes/users.ts',
      indexStatus: 'A',
      worktreeStatus: ' ',
      staged: true,
      unstaged: false,
      untracked: false
    },
    {
      path: 'docs/notes.md',
      indexStatus: '?',
      worktreeStatus: '?',
      staged: false,
      unstaged: false,
      untracked: true
    }
  ]
}

export const activeStagedRowScenario = defineFixture({
  width: 320,
  store: {
    openFiles: [
      makeOpenFile({
        id: `${TASK_ROOT}/acme-api/src/routes/users.ts::staged`,
        worktreeId: route.worktreeId,
        filePath: `${TASK_ROOT}/acme-api/src/routes/users.ts`,
        relativePath: 'acme-api/src/routes/users.ts',
        mode: 'diff',
        diffSource: 'staged'
      })
    ],
    activeFileIdByWorktree: {
      [route.worktreeId]: `${TASK_ROOT}/acme-api/src/routes/users.ts::staged`
    },
    activeTabTypeByWorktree: { [route.worktreeId]: 'editor' }
  },
  render: () => (
    <TaskFolderRepoCard
      route={route}
      taskFolderRoot={TASK_ROOT}
      anchorCheckoutPath=""
      isMac={false}
      repo={dirtyRepo}
      showIncludeToggle
      included
      onToggleInclude={() => {}}
      defaultExpanded
      pushDisabled={false}
      onPushAndPr={() => {}}
    />
  )
})
