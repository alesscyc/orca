import { GIT_GRAPH_WORKSPACE_MEMBER_CAPABILITY } from '../../../../../shared/source-control/runtime/git-graph-capabilities'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'
import type { RuntimeGitContext } from './runtime-git-client-context'

export type RuntimeGitMemberContext = RuntimeGitContext & { memberRootPath: string }

export function isRuntimeGitMemberContext(
  context: RuntimeGitContext
): context is RuntimeGitMemberContext {
  return Boolean(context.memberRootPath)
}

/**
 * Runs a Git call in a member repository of the workspace. Local and remote both go through the
 * runtime RPC, so the owning host authorizes the member root; an older host would ignore it.
 */
export function callRuntimeGitMemberRpc<TResult>(
  context: RuntimeGitMemberContext,
  method: string,
  params: Record<string, unknown>,
  options: { timeoutMs?: number; responseTimeoutMs?: number; beforeSend?: () => void } = {}
): Promise<TResult> {
  const fullParams = {
    ...params,
    worktree: toRuntimeWorktreeSelector(context.worktreeId ?? ''),
    memberRootPath: context.memberRootPath
  }
  return callRuntimeRpc<TResult>(context.target, method, undefined, {
    ...options,
    paramsForStatus: (status) => {
      if (
        context.target.kind === 'environment' &&
        !status?.capabilities?.includes(GIT_GRAPH_WORKSPACE_MEMBER_CAPABILITY)
      ) {
        throw new Error(
          translate(
            'gitGraph.memberUpdateHost',
            'Update Orca on this host to open the Git Graph of this repository.'
          )
        )
      }
      return fullParams
    }
  })
}
