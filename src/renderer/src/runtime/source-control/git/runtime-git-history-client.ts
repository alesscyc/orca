import type {
  GitHistoryItemRef,
  GitHistoryOptions,
  GitHistoryResult
} from '../../../../../shared/git/history/git-history-types'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import { callRuntimeGitMemberRpc, isRuntimeGitMemberContext } from './runtime-git-member-call'

export async function getRuntimeGitRefs(
  context: RuntimeGitContext,
  query?: string
): Promise<GitHistoryItemRef[]> {
  if (isRuntimeGitMemberContext(context)) {
    return callRuntimeGitMemberRpc(context, 'git.refs', { query }, { timeoutMs: 15_000 })
  }
  if (context.target.kind === 'local' || !context.worktreeId) {
    return window.api.git.refs({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      query
    })
  }
  return callRuntimeRpc(
    context.target,
    'git.refs',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), query },
    { timeoutMs: 15_000 }
  )
}

export async function getRuntimeGitHistory(
  context: RuntimeGitContext,
  /** `wakeWslDistro`: Refresh, a user act that may start a stopped WSL distro. */
  { wakeWslDistro, ...options }: GitHistoryOptions & { wakeWslDistro?: boolean } = {}
): Promise<GitHistoryResult> {
  if (isRuntimeGitMemberContext(context)) {
    return callRuntimeGitMemberRpc(
      context,
      'git.history',
      { ...options, ...(wakeWslDistro ? { wakeWslDistro: true } : {}) },
      { timeoutMs: 15_000 }
    )
  }
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.history({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      ...options,
      ...(wakeWslDistro && !context.connectionId ? { wakeWslDistro: true } : {})
    })
  }
  return callRuntimeRpc<GitHistoryResult>(
    target,
    'git.history',
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      ...options,
      ...(wakeWslDistro ? { wakeWslDistro: true } : {})
    },
    { timeoutMs: 15_000 }
  )
}
