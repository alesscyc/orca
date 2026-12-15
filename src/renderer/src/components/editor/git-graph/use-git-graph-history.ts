import { useEffect } from 'react'
import { useStore } from 'zustand'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useGitGraphScope } from '@/lib/source-control/graph/git-graph-tab'
import { gitGraphHistoryForTab } from './git-graph-tab-controllers'
import type { GitWorkspaceMember } from '../../../../../shared/editor/views/editor-tab-view-types'
import type {
  GitHistoryRefs,
  GitHistoryResult
} from '../../../../../shared/git/history/git-history-types'

export function gitGraphFilterSupported(result?: GitHistoryResult): boolean | undefined {
  return result ? result.refs !== undefined : undefined
}

export function useGitGraphHistory(worktreeId: string, member?: GitWorkspaceMember) {
  const controller = gitGraphHistoryForTab(worktreeId, member)
  const filterKey = controller.identity.filterKey
  const filter = useAppStoreKey(
    'gitGraphFiltersByWorktree',
    (gitGraphFiltersByWorktree) => gitGraphFiltersByWorktree?.[filterKey] ?? 'all'
  )
  const scope = useGitGraphScope(worktreeId, controller.executionHostId, controller.member)
  const view = useStore(controller.view)
  useEffect(() => controller.attach(), [controller])

  return {
    ...view,
    filter,
    scope,
    controller,
    changeFilter: (refs: GitHistoryRefs) =>
      useAppStore.setState((state) => ({
        gitGraphFiltersByWorktree: {
          ...state.gitGraphFiltersByWorktree,
          [filterKey]: Array.isArray(refs) ? [...new Set(refs)].sort() : refs
        }
      })),
    refresh: controller.refresh,
    loadMore: controller.loadMore,
    reveal: controller.reveal
  }
}
