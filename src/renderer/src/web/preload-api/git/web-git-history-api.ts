import type { PreloadApi } from '../../../../../preload/api-types'
import { toRuntimeWorktreeSelector } from '../../../runtime/rpc/targets/runtime-worktree-selector'
import { resolveRuntimeWorktreeByPath } from '../workspaces/web-runtime-worktree-catalog'
import { callRuntimeResult, getRemoteRuntimeStatus } from '../../runtime/client/web-runtime-calls'
import { GIT_BLAME_REV_CAPABILITY } from '../../../../../shared/source-control/runtime/git-graph-capabilities'

export function createGitHistoryApi(): Pick<PreloadApi['git'], 'history' | 'refs' | 'blame'> {
  return {
    refs: async ({ worktreePath, query }) => {
      const worktree = await resolveRuntimeWorktreeByPath(worktreePath)
      return callRuntimeResult('git.refs', {
        worktree: toRuntimeWorktreeSelector(worktree.id),
        query
      })
    },
    history: async ({
      worktreePath,
      limit,
      baseRef,
      branchOnly,
      branchListOnly,
      skip,
      refs,
      historyToken,
      wakeWslDistro
    }) => {
      const worktree = await resolveRuntimeWorktreeByPath(worktreePath)
      return callRuntimeResult('git.history', {
        worktree: toRuntimeWorktreeSelector(worktree.id),
        limit,
        baseRef,
        branchOnly,
        branchListOnly,
        refs,
        historyToken,
        skip,
        ...(wakeWslDistro ? { wakeWslDistro: true } : {})
      })
    },
    blame: async ({ worktreePath, filePath, knownHeadOid, rev }) => {
      // An older host would ignore `rev` and answer with HEAD's blame.
      if (rev && rev !== 'HEAD') {
        const status = await getRemoteRuntimeStatus()
        if (status.capabilities?.includes(GIT_BLAME_REV_CAPABILITY) !== true) {
          return { kind: 'unavailable' }
        }
      }
      const worktree = await resolveRuntimeWorktreeByPath(worktreePath)
      return callRuntimeResult(
        'git.blame',
        {
          worktree: toRuntimeWorktreeSelector(worktree.id),
          filePath,
          knownHeadOid,
          ...(rev ? { rev } : {})
        },
        // Large files with long history take seconds to blame, past the 30s default.
        120_000
      )
    }
  }
}
