import { normalizeRuntimePathForIdentity } from '../../../../../shared/file-access/runtime-path-identity'
import type { GitWorkspaceMember } from '../../../../../shared/editor/views/editor-tab-view-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

/** Which repository a Git Graph tab shows: the workspace's own checkout, or one of its member repos. */
export type GitGraphTarget = { worktreeId: string; member?: GitWorkspaceMember }

const MEMBER_TAB_MARKER = '::git-graph::member:'

/** The anchor checkout is the workspace's own repo, so it shares the workspace's graph tab. */
export function gitGraphTarget(
  worktreeId: string,
  member?: GitWorkspaceMember,
  anchorCheckoutPath?: string
): GitGraphTarget {
  if (
    !member ||
    (anchorCheckoutPath &&
      normalizeRuntimePathForIdentity(member.rootPath) ===
        normalizeRuntimePathForIdentity(anchorCheckoutPath))
  ) {
    return { worktreeId }
  }
  return { worktreeId, member }
}

export function gitGraphTabIdentity(target: GitGraphTarget): {
  tabId: string
  /** Key of the tab's ref filter, so filtering one repo's graph leaves the others alone. */
  filterKey: string
  title: string
} {
  if (!target.member) {
    return {
      tabId: `${target.worktreeId}::git-graph`,
      filterKey: target.worktreeId,
      title: gitGraphTitle(undefined)
    }
  }
  const tabId = `${target.worktreeId}${MEMBER_TAB_MARKER}${normalizeRuntimePathForIdentity(target.member.rootPath)}`
  return {
    tabId,
    filterKey: tabId,
    title: gitGraphTitle(target.member)
  }
}

export function gitGraphTitle(member: GitWorkspaceMember | undefined, t: Translate = translate) {
  return member
    ? t('gitGraph.memberTitle', 'Git Graph · {{name}}', { name: member.displayName })
    : t('gitGraph.title', 'Git Graph')
}

/** Keeps a member repository's commit diff tabs apart from the workspace's own. */
export function gitMemberIdSuffix(member: GitWorkspaceMember | undefined): string {
  return member ? `::member:${normalizeRuntimePathForIdentity(member.rootPath)}` : ''
}

export function isMemberGitGraphTabId(id: string): boolean {
  return id.includes(MEMBER_TAB_MARKER)
}
