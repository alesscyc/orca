import { useEffect } from 'react'
import { MULTI_REPO_STATUS_REFRESH_EVENT } from '@/lib/source-control/graph/git-graph-refresh-event'

/** Re-reads a multi-repo card list when a Git Graph action changed one of its workspace's repos. */
export function useMultiRepoStatusRefresh(workspaceId: string, reload: () => void): void {
  useEffect(() => {
    const onRefresh = (event: Event): void => {
      if (event instanceof CustomEvent && event.detail === workspaceId) {
        reload()
      }
    }
    window.addEventListener(MULTI_REPO_STATUS_REFRESH_EVENT, onRefresh)
    return () => window.removeEventListener(MULTI_REPO_STATUS_REFRESH_EVENT, onRefresh)
  }, [workspaceId, reload])
}
