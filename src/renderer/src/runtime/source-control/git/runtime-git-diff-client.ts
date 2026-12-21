import type {
  GitBranchCompareResult,
  GitCommitCompareResult,
  GitDiffResult
} from '../../../../../shared/git/diff/git-diff-compare-types'
import { resolveLocalWorktreePath, type RuntimeGitContext } from './runtime-git-client-context'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { callRuntimeGitMemberRpc, isRuntimeGitMemberContext } from './runtime-git-member-call'
import { RuntimeRpcCallError } from '../../rpc/calls/runtime-rpc-result'
import { GIT_DIFF_TOO_LARGE_CODE } from '../../../../../shared/git/diff/git-diff-transport-budget'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'
import {
  getGitDiffEncodingOptions,
  type GitDiffEncodingOptions
} from '../../../../../shared/git/diff/git-diff-encoding'
import { GIT_DIFF_TASK_FOLDER_MEMBER_CAPABILITY } from '../../../../../shared/source-control/runtime/source-control-runtime-capabilities'
import { translate } from '@/i18n/i18n'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

export function gitDiffEncodingFromSettings(
  settings: Pick<GlobalSettings, 'diffFileEncoding' | 'diffGuessFileEncoding'> | null | undefined
): GitDiffEncodingOptions {
  return getGitDiffEncodingOptions(settings?.diffFileEncoding, settings?.diffGuessFileEncoding)
}

type GitDiffReadOptions = {
  /** Showing a diff tab or its Retry may start a stopped WSL distro. */
  wakeWslDistro?: boolean
  encoding?: GitDiffEncodingOptions
}

function localWakeArgs(
  context: RuntimeGitContext,
  options: GitDiffReadOptions | undefined
): { wakeWslDistro?: true } {
  return options?.wakeWslDistro && !context.connectionId ? { wakeWslDistro: true } : {}
}

function rpcWakeArgs(options: GitDiffReadOptions | undefined): { wakeWslDistro?: true } {
  return options?.wakeWslDistro ? { wakeWslDistro: true } : {}
}

function encodingArgs(options: GitDiffReadOptions | undefined): {
  encoding?: GitDiffEncodingOptions
} {
  return options?.encoding ? { encoding: options.encoding } : {}
}

const TOO_LARGE_FOR_CONNECTION: GitDiffResult = {
  kind: 'binary',
  originalContent: '',
  modifiedContent: '',
  originalIsBinary: true,
  modifiedIsBinary: true,
  tooLarge: true,
  tooLargeForConnection: true
}

// Why: a remote host refuses a diff past its reply budget; that is a render mode, like the local read cap, not a failure.
async function orTooLargeForConnection(read: Promise<GitDiffResult>): Promise<GitDiffResult> {
  try {
    return await read
  } catch (error) {
    if (error instanceof RuntimeRpcCallError && error.code === GIT_DIFF_TOO_LARGE_CODE) {
      return TOO_LARGE_FOR_CONNECTION
    }
    throw error
  }
}

export async function getRuntimeGitDiff(
  context: RuntimeGitContext,
  args: { filePath: string; staged: boolean; compareAgainstHead?: boolean; oldPath?: string },
  /** `taskFolderMemberRoot`: a Git member checkout of the context's Task Folder; `args` paths are then relative to it. */
  options?: GitDiffReadOptions & { taskFolderMemberRoot?: string }
): Promise<GitDiffResult> {
  const target = context.target
  const memberRoot = options?.taskFolderMemberRoot
  if (target.kind === 'local' || !context.worktreeId) {
    return orTooLargeForConnection(
      window.api.git.diff({
        worktreePath: memberRoot ?? resolveLocalWorktreePath(context),
        filePath: args.filePath,
        staged: args.staged,
        compareAgainstHead: args.compareAgainstHead,
        ...(args.oldPath ? { oldPath: args.oldPath } : {}),
        connectionId: context.connectionId,
        ...(memberRoot && context.worktreeId ? { taskFolderWorktreeId: context.worktreeId } : {}),
        ...encodingArgs(options),
        ...localWakeArgs(context, options)
      })
    )
  }
  const params = {
    worktree: toRuntimeWorktreeSelector(context.worktreeId),
    ...args,
    ...(memberRoot ? { taskFolderMemberRoot: memberRoot } : {}),
    ...encodingArgs(options),
    ...rpcWakeArgs(options)
  }
  return orTooLargeForConnection(
    callRuntimeRpc<GitDiffResult>(target, 'git.diff', undefined, {
      timeoutMs: 15_000,
      paramsForStatus: (status) => {
        // An older host would drop the member root and silently diff its own checkout instead.
        if (memberRoot && !status?.capabilities?.includes(GIT_DIFF_TASK_FOLDER_MEMBER_CAPABILITY)) {
          throw new Error(
            translate(
              'sourceControl.multiRepo.memberDiffUpdateRequired',
              'Update Orca on this host to view diffs of this Task Folder repository.'
            )
          )
        }
        return params
      }
    })
  )
}

export async function getRuntimeGitBranchCompare(
  context: RuntimeGitContext,
  baseRef: string,
  admissionTier: 'interactive' | 'background' = 'interactive'
): Promise<GitBranchCompareResult> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.branchCompare({
      worktreePath: resolveLocalWorktreePath(context),
      baseRef,
      connectionId: context.connectionId,
      admissionTier
    })
  }
  return callRuntimeRpc<GitBranchCompareResult>(
    target,
    'git.branchCompare',
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      baseRef,
      admissionTier
    },
    { timeoutMs: 15_000 }
  )
}

export async function getRuntimeGitCommitCompare(
  context: RuntimeGitContext,
  commitId: string
): Promise<GitCommitCompareResult> {
  if (isRuntimeGitMemberContext(context)) {
    return callRuntimeGitMemberRpc(
      context,
      'git.commitCompare',
      { commitId, wakeWslDistro: true },
      { timeoutMs: 15_000 }
    )
  }
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.commitCompare({
      worktreePath: resolveLocalWorktreePath(context),
      commitId,
      connectionId: context.connectionId
    })
  }
  return callRuntimeRpc<GitCommitCompareResult>(
    target,
    'git.commitCompare',
    // Only opening a commit asks, a user act; the local twin is ungated.
    { worktree: toRuntimeWorktreeSelector(context.worktreeId), commitId, wakeWslDistro: true },
    { timeoutMs: 15_000 }
  )
}

export async function getRuntimeGitBranchDiff(
  context: RuntimeGitContext,
  args: {
    compare: { baseRef: string; baseOid: string; headOid: string; mergeBase: string }
    filePath: string
    oldPath?: string
  },
  options?: GitDiffReadOptions
): Promise<GitDiffResult> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return orTooLargeForConnection(
      window.api.git.branchDiff({
        worktreePath: resolveLocalWorktreePath(context),
        compare: args.compare,
        filePath: args.filePath,
        oldPath: args.oldPath,
        connectionId: context.connectionId,
        ...encodingArgs(options),
        ...localWakeArgs(context, options)
      })
    )
  }
  return orTooLargeForConnection(
    callRuntimeRpc<GitDiffResult>(
      target,
      'git.branchDiff',
      {
        worktree: toRuntimeWorktreeSelector(context.worktreeId),
        ...args,
        ...encodingArgs(options),
        ...rpcWakeArgs(options)
      },
      { timeoutMs: 15_000 }
    )
  )
}

export async function getRuntimeGitCommitDiff(
  context: RuntimeGitContext,
  args: {
    commitOid: string
    parentOid?: string | null
    filePath: string
    oldPath?: string
  },
  options?: GitDiffReadOptions
): Promise<GitDiffResult> {
  if (isRuntimeGitMemberContext(context)) {
    return orTooLargeForConnection(
      callRuntimeGitMemberRpc(
        context,
        'git.commitDiff',
        { ...args, ...encodingArgs(options), ...rpcWakeArgs(options) },
        { timeoutMs: 15_000 }
      )
    )
  }
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    return orTooLargeForConnection(
      window.api.git.commitDiff({
        worktreePath: resolveLocalWorktreePath(context),
        commitOid: args.commitOid,
        parentOid: args.parentOid,
        filePath: args.filePath,
        oldPath: args.oldPath,
        connectionId: context.connectionId,
        ...encodingArgs(options),
        ...localWakeArgs(context, options)
      })
    )
  }
  return orTooLargeForConnection(
    callRuntimeRpc<GitDiffResult>(
      target,
      'git.commitDiff',
      {
        worktree: toRuntimeWorktreeSelector(context.worktreeId),
        ...args,
        ...encodingArgs(options),
        ...rpcWakeArgs(options)
      },
      { timeoutMs: 15_000 }
    )
  )
}
