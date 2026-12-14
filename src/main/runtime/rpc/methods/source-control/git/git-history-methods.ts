import { defineMethod } from '../../../core'
import { gitCommandsFor } from './git-member-scope'
import {
  GitCommitCompare,
  GitHistory,
  GitRefs,
  GitRemoteCommitUrl
} from '../../../../../../shared/rpc-contract/source-control/git-params'

// Git Graph reads; each may run in a member repository of the workspace.
export const GIT_HISTORY_METHODS = [
  defineMethod({
    name: 'git.refs',
    permission: 'workspace',
    share: 'not-shared',
    params: GitRefs,
    handler: async (params, { runtime }) =>
      (await gitCommandsFor(runtime, params)).getRuntimeGitRefs(params.worktree, params.query)
  }),
  defineMethod({
    name: 'git.history',
    permission: 'workspace',
    share: 'not-shared',
    params: GitHistory,
    handler: async (params, { runtime }) =>
      (await gitCommandsFor(runtime, params)).getRuntimeGitHistory(params.worktree, {
        limit: params.limit,
        baseRef: params.baseRef,
        branchOnly: params.branchOnly,
        branchListOnly: params.branchListOnly,
        refs: params.refs,
        historyToken: params.historyToken,
        skip: params.skip
      })
  }),
  defineMethod({
    name: 'git.commitCompare',
    permission: 'workspace',
    share: 'not-shared',
    params: GitCommitCompare,
    handler: async (params, { runtime }) =>
      (await gitCommandsFor(runtime, params)).getRuntimeGitCommitCompare(
        params.worktree,
        params.commitId
      )
  }),
  defineMethod({
    name: 'git.remoteCommitUrl',
    permission: 'workspace',
    share: 'not-shared',
    params: GitRemoteCommitUrl,
    handler: async (params, { runtime }) =>
      (await gitCommandsFor(runtime, params)).getRuntimeGitRemoteCommitUrl(
        params.worktree,
        params.sha
      )
  })
]
