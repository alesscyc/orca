export const GIT_HISTORY_REFS_CAPABILITY = 'git.history-refs.v1' as const
export const GIT_GRAPH_TAB_CAPABILITY = 'layout.git-graph-tab.v1' as const
export const GIT_COMMIT_ACTIONS_CAPABILITY = 'git.commit-actions.v1' as const
export const GIT_BLAME_CAPABILITY = 'git.blame.v1' as const
// Older hosts ignore `rev` and would blame HEAD; callers gate non-HEAD blame on this.
export const GIT_BLAME_REV_CAPABILITY = 'git.blame.rev.v1' as const
// Older hosts drop memberRootPath and would run Git Graph reads and actions in the workspace's own checkout.
export const GIT_GRAPH_WORKSPACE_MEMBER_CAPABILITY = 'git.graph.workspace-member.v1' as const
