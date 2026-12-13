import type {
  GitBlameReadOptions,
  GitBlameResult
} from '../../../../../shared/git/blame/git-blame-types'
import {
  GIT_BLAME_CAPABILITY,
  GIT_BLAME_REV_CAPABILITY
} from '../../../../../shared/source-control/runtime/git-graph-capabilities'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'
import { runtimeEnvironmentSupportsCapability } from '../../rpc/compatibility/runtime-capability-proof'

const UNAVAILABLE: GitBlameResult = { kind: 'unavailable' }

/**
 * Blame is passive: older hosts and failed reads show nothing rather than an error. A host that
 * can't blame `rev` answers unavailable rather than HEAD's attribution.
 */
export async function getRuntimeGitBlame(
  context: RuntimeGitContext,
  filePath: string,
  { knownHeadOid, rev }: GitBlameReadOptions = {}
): Promise<GitBlameResult> {
  const target = context.target
  const revParam = rev && rev !== 'HEAD' ? { rev } : {}
  try {
    if (target.kind === 'local' || !context.worktreeId) {
      return await window.api.git.blame({
        worktreePath: resolveLocalWorktreePath(context),
        filePath,
        knownHeadOid,
        ...revParam,
        connectionId: context.connectionId
      })
    }
    const capability = revParam.rev ? GIT_BLAME_REV_CAPABILITY : GIT_BLAME_CAPABILITY
    if (!(await runtimeEnvironmentSupportsCapability(target.environmentId, capability))) {
      return UNAVAILABLE
    }
    return await callRuntimeRpc<GitBlameResult>(
      target,
      'git.blame',
      {
        worktree: toRuntimeWorktreeSelector(context.worktreeId),
        filePath,
        knownHeadOid,
        ...revParam
      },
      // Large files with long history take seconds to blame.
      { timeoutMs: 120_000 }
    )
  } catch {
    return UNAVAILABLE
  }
}
