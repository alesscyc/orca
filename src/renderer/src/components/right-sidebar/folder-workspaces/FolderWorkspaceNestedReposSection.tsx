import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, GitBranch } from 'lucide-react'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { MultiRepoWorkspaceStatusSnapshot } from '../../../../../shared/project/source-control/multi-repo-source-control-types'
import { useTranslate } from '@/i18n/use-translate'
import { Badge } from '@/components/ui/badge'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { useMultiRepoStatusRefresh } from '../source-control/panel/use-multi-repo-status-refresh'
import { RepoGitGraphButton } from '../source-control/sync/repo-git-graph-button'

type FolderWorkspaceNestedReposSectionProps = {
  folderWorkspace: FolderWorkspace
  refreshTick: number
}

export function FolderWorkspaceNestedReposSection({
  folderWorkspace,
  refreshTick
}: FolderWorkspaceNestedReposSectionProps): React.JSX.Element | null {
  const [read, setRead] = useState<{
    folderPath: string
    snapshot: MultiRepoWorkspaceStatusSnapshot | null
  } | null>(null)
  const [graphRefreshTick, setGraphRefreshTick] = useState(0)
  const workspaceId = folderWorkspaceKey(folderWorkspace.id)
  const triggerRefresh = useCallback(() => setGraphRefreshTick((n) => n + 1), [])

  const isLocalFolder =
    !folderWorkspace.connectionId &&
    (!folderWorkspace.executionHostId ||
      folderWorkspace.executionHostId === LOCAL_EXECUTION_HOST_ID)
  const { folderPath, taskFolderMembers } = folderWorkspace
  const snapshot = isLocalFolder && read?.folderPath === folderPath ? read.snapshot : null

  useEffect(() => {
    if (!isLocalFolder) {
      return
    }
    let active = true
    const settle = (next: MultiRepoWorkspaceStatusSnapshot | null): void => {
      if (active) {
        setRead({ folderPath, snapshot: next })
      }
    }
    void window.api.projects
      .getMultiRepoStatus({
        workspaceRoot: folderPath,
        explicitMembers: taskFolderMembers,
        discoverNested: true
      })
      .then(settle, () => settle(null))
    return () => {
      active = false
    }
  }, [isLocalFolder, folderPath, taskFolderMembers, refreshTick, graphRefreshTick])

  useMultiRepoStatusRefresh(workspaceId, triggerRefresh)

  if (!snapshot || snapshot.repositories.length === 0) {
    return null
  }

  return <RepositoryStatusList snapshot={snapshot} workspaceId={workspaceId} />
}

export function RepositoryStatusList({
  snapshot,
  workspaceId
}: {
  snapshot: MultiRepoWorkspaceStatusSnapshot
  workspaceId?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [collapsedByRoot, setCollapsedByRoot] = useState<Record<string, boolean>>({})
  const isMac = useMemo(() => navigator.userAgent.includes('Mac'), [])
  return (
    <div className="space-y-2">
      <div className="px-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
        {t('sourceControl.multiRepo.heading', 'Workspace repositories ({{count}})', {
          count: snapshot.repositories.length
        })}
      </div>
      {snapshot.repositories.map((repo) => {
        const isCollapsed = collapsedByRoot[repo.rootPath] ?? repo.changes.length === 0
        return (
          <section
            key={repo.rootPath}
            className="overflow-hidden rounded-lg border border-border bg-card"
          >
            <div className="flex items-center gap-1 pr-2 hover:bg-accent">
              <button
                aria-expanded={!isCollapsed}
                type="button"
                onClick={() =>
                  setCollapsedByRoot((prev) => ({ ...prev, [repo.rootPath]: !isCollapsed }))
                }
                className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left text-xs"
              >
                {isCollapsed ? (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate font-medium text-foreground">{repo.displayName}</span>
                {repo.branch ? (
                  <span className="inline-flex items-center gap-1 truncate font-mono text-2xs text-muted-foreground">
                    <GitBranch className="size-3 shrink-0" />
                    {repo.branch}
                  </span>
                ) : null}
              </button>
              {workspaceId ? (
                <RepoGitGraphButton
                  worktreeId={workspaceId}
                  member={{ rootPath: repo.rootPath, displayName: repo.displayName }}
                  placementWorkspaceId={workspaceId}
                  repoError={repo.error}
                  isMac={isMac}
                />
              ) : null}
              <Badge variant="secondary" className="shrink-0">
                {repo.error
                  ? t('sourceControl.multiRepo.unavailable', 'Unavailable')
                  : repo.changes.length}
              </Badge>
            </div>
            {!isCollapsed ? (
              <div className="border-t border-border px-3 py-2">
                {repo.error ? (
                  <p className="text-2xs text-destructive wrap-anywhere">{repo.error}</p>
                ) : repo.changes.length === 0 ? (
                  <p className="text-2xs text-muted-foreground">
                    {t('sourceControl.multiRepo.clean', 'Working tree clean')}
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {repo.changes.map((change) => (
                      <li
                        key={change.path}
                        className="flex items-center justify-between gap-2 font-mono text-2xs"
                      >
                        <span className="truncate text-foreground">{change.path}</span>
                        <span className="shrink-0 text-muted-foreground">
                          {change.untracked
                            ? 'U'
                            : change.staged && change.unstaged
                              ? `${change.indexStatus}${change.worktreeStatus}`
                              : change.staged
                                ? change.indexStatus
                                : change.worktreeStatus}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
