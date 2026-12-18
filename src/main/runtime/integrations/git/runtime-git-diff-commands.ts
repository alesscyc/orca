import fs from 'node:fs/promises'
import path from 'node:path'
import {
  authorizeRuntimeTaskFolderGitMember,
  isRealPathInsideOrEqual
} from './runtime-git-member-root'
import type {
  GitBranchCompareResult,
  GitCommitCompareResult,
  GitDiffResult
} from '../../../../shared/git/diff/git-diff-compare-types'
import type {
  GitBlameReadOptions,
  GitBlameResult
} from '../../../../shared/git/blame/git-blame-types'
import type { GitDiffEncodingOptions } from '../../../../shared/git/diff/git-diff-encoding'
import { assertGitDiffWithinTransportBudget } from '../../../../shared/git/diff/git-diff-transport-budget'
import { getBranchDiff } from '../../../git/source-control/comparisons/branch-diff'
import type { GitAdmissionTier } from '../../../../shared/rpc-contract/source-control/git-admission-tier-params'
import { normalizeRuntimeRelativePath } from '../../files/paths/runtime-relative-paths'
import {
  localGitOptionsForTarget,
  normalizeRuntimeGitRelativePath,
  requireLocalRuntimeGitRoute,
  requireRuntimeGitProvider,
  type RuntimeGitCommandHost,
  type RuntimeGitTarget
} from './runtime-git-command-target'

// Why: only a member this host recorded or its project configures may be read, and no symlink may lead the read out of it.
async function effectiveTaskFolderGitMemberRoot(
  host: RuntimeGitCommandHost,
  target: RuntimeGitTarget,
  memberRoot: string,
  relativePaths: readonly string[]
): Promise<string> {
  const checkoutPath = await authorizeRuntimeTaskFolderGitMember(host, target, memberRoot)
  const realRoot = await fs.realpath(checkoutPath)
  for (const relativePath of relativePaths) {
    const real = await realpathOfDeepestExisting(path.join(checkoutPath, relativePath))
    if (!isRealPathInsideOrEqual(realRoot, real)) {
      throw new Error('Access denied: path leaves the Task Folder member checkout')
    }
  }
  return checkoutPath
}

// A deleted or not-yet-created file still has to resolve through its existing parent folders.
async function realpathOfDeepestExisting(candidate: string): Promise<string> {
  try {
    return await fs.realpath(candidate)
  } catch (error) {
    const parent = path.dirname(candidate)
    if (
      !(error instanceof Error && 'code' in error && error.code === 'ENOENT') ||
      parent === candidate
    ) {
      throw error
    }
    return path.join(await realpathOfDeepestExisting(parent), path.basename(candidate))
  }
}

export class RuntimeGitDiffCommands {
  constructor(private readonly host: RuntimeGitCommandHost) {}

  // Why: cap the payload after execution-host dispatch.
  async getRuntimeGitDiff(
    worktreeSelector: string,
    filePath: string,
    staged: boolean,
    compareAgainstHead?: boolean,
    maxContentBytes?: number,
    oldPath?: string,
    encoding?: GitDiffEncodingOptions,
    taskFolderMemberRoot?: string
  ): Promise<GitDiffResult> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const provider = requireRuntimeGitProvider(target, {
      diffContent: { ...encoding, maxContentBytes }
    })
    const relativePath = normalizeRuntimeGitRelativePath(filePath)
    const oldRelativePath = oldPath ? normalizeRuntimeGitRelativePath(oldPath) : undefined
    const gitRoot =
      taskFolderMemberRoot === undefined
        ? target.worktree.path
        : await effectiveTaskFolderGitMemberRoot(
            this.host,
            target,
            taskFolderMemberRoot,
            oldRelativePath ? [relativePath, oldRelativePath] : [relativePath]
          )
    return assertGitDiffWithinTransportBudget(
      await provider.getDiff(gitRoot, relativePath, staged, compareAgainstHead, oldRelativePath),
      maxContentBytes
    )
  }

  async getRuntimeGitBranchCompare(
    worktreeSelector: string,
    baseRef: string,
    admissionTier: GitAdmissionTier = 'interactive'
  ): Promise<GitBranchCompareResult> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    return requireRuntimeGitProvider(target).getBranchCompare(target.worktree.path, baseRef, {
      admissionTier
    })
  }

  async getRuntimeGitCommitCompare(
    worktreeSelector: string,
    commitId: string
  ): Promise<GitCommitCompareResult> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    return requireRuntimeGitProvider(target).getCommitCompare(target.worktree.path, commitId)
  }

  async getRuntimeGitBranchDiff(
    worktreeSelector: string,
    compare: { mergeBase: string; headOid: string },
    filePath: string,
    oldPath?: string,
    maxContentBytes?: number,
    encoding?: GitDiffEncodingOptions
  ): Promise<GitDiffResult> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePath = normalizeRuntimeGitRelativePath(filePath)
    const oldRelativePath = oldPath ? normalizeRuntimeGitRelativePath(oldPath) : undefined
    requireLocalRuntimeGitRoute(target)
    return assertGitDiffWithinTransportBudget(
      await getBranchDiff(
        target.worktree.path,
        {
          mergeBase: compare.mergeBase,
          headOid: compare.headOid,
          filePath: relativePath,
          oldPath: oldRelativePath
        },
        {
          ...localGitOptionsForTarget(target),
          admissionTier: 'interactive',
          ...encoding,
          maxContentBytes
        }
      ),
      maxContentBytes
    )
  }

  async getRuntimeGitCommitDiff(
    worktreeSelector: string,
    args: { commitOid: string; parentOid?: string | null; filePath: string; oldPath?: string },
    maxContentBytes?: number,
    encoding?: GitDiffEncodingOptions
  ): Promise<GitDiffResult> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const relativePath = normalizeRuntimeRelativePath(args.filePath)
    const oldRelativePath = args.oldPath ? normalizeRuntimeRelativePath(args.oldPath) : undefined
    return assertGitDiffWithinTransportBudget(
      await requireRuntimeGitProvider(target, {
        diffContent: { ...encoding, maxContentBytes }
      }).getCommitDiff(target.worktree.path, {
        commitOid: args.commitOid,
        parentOid: args.parentOid,
        filePath: relativePath,
        oldPath: oldRelativePath
      }),
      maxContentBytes
    )
  }

  async getRuntimeGitRemoteFileUrl(
    worktreeSelector: string,
    relativePath: string,
    line: number,
    endLine?: number
  ): Promise<string | null> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    const normalizedRelativePath = normalizeRuntimeGitRelativePath(relativePath)
    return requireRuntimeGitProvider(target).getRemoteFileUrl(
      target.worktree.path,
      normalizedRelativePath,
      line,
      endLine
    )
  }

  async getRuntimeGitRemoteCommitUrl(
    worktreeSelector: string,
    sha: string
  ): Promise<string | null> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    return requireRuntimeGitProvider(target).getRemoteCommitUrl(target.worktree.path, sha)
  }

  async getRuntimeGitBlame(
    worktreeSelector: string,
    filePath: string,
    request: GitBlameReadOptions = {}
  ): Promise<GitBlameResult> {
    const target = await this.host.resolveRuntimeGitTarget(worktreeSelector)
    return requireRuntimeGitProvider(target).getBlame(
      target.worktree.path,
      normalizeRuntimeGitRelativePath(filePath),
      request
    )
  }
}
