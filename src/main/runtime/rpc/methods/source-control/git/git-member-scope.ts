import type { OrcaRuntimeService } from '../../../../orca-runtime'
import type { RuntimeGitCommandSurface } from '../../../../integrations/git/runtime-git-command-surface'

/** The workspace's own Git commands, or those of a member repository this host authorizes. */
export function gitCommandsFor(
  runtime: OrcaRuntimeService,
  params: { worktree: string; memberRootPath?: string }
): Promise<RuntimeGitCommandSurface> {
  return params.memberRootPath === undefined
    ? Promise.resolve(runtime)
    : runtime.gitCommandsForWorkspaceMember(params.worktree, params.memberRootPath)
}
