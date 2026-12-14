import { GitGraphHistoryController } from './git-graph-history-controller'
import { gitGraphTabIdentity } from '@/lib/source-control/graph/git-graph-target'
import type { GitWorkspaceMember } from '../../../../../shared/editor/views/editor-tab-view-types'

const controllers = new Map<string, GitGraphHistoryController>()
export function gitGraphHistoryForTab(
  worktreeId: string,
  member?: GitWorkspaceMember
): GitGraphHistoryController {
  const id = gitGraphTabIdentity({ worktreeId, member }).tabId
  let controller = controllers.get(id)
  if (!controller) {
    controller = new GitGraphHistoryController(worktreeId, member)
    controllers.set(id, controller)
  }
  return controller
}

export function disposeGitGraphHistory(tabId: string): void {
  controllers.get(tabId)?.dispose()
  controllers.delete(tabId)
}

export function setGitGraphViewport(
  controller: GitGraphHistoryController,
  field: 'scrollOffset' | 'graphWidth',
  value: number
): void {
  controller[field] = value
}

export function getGitGraphViewport(
  controller: GitGraphHistoryController,
  field: 'scrollOffset' | 'graphWidth'
): number {
  return controller[field]
}
