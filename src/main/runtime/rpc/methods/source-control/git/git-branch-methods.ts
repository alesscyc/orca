import { defineMethod } from '../../../core'
import { gitCommandsFor } from './git-member-scope'
import { GitSwitchBranch } from '../../../../../../shared/rpc-contract/source-control/git-params'

export const GIT_BRANCH_METHODS = [
  defineMethod({
    name: 'git.switchBranch',
    permission: 'workspace',
    share: 'not-shared',
    params: GitSwitchBranch,
    handler: async (params, { runtime }) =>
      (await gitCommandsFor(runtime, params)).switchRuntimeGitBranch(params.worktree, params.target)
  })
]
