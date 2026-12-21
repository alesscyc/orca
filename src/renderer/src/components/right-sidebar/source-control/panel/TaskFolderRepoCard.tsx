import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, GitPullRequest } from 'lucide-react'
import type { MultiRepoRepositoryStatus } from '../../../../../../shared/project/source-control/multi-repo-source-control-types'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { basename, dirname } from '@/lib/path'
import { STATUS_COLORS } from '@/lib/source-control/paths/git-path-decoration'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'
import { useSourceControlRowOpening } from '../listing/use-row-opening'
import { getSourceControlRowHighlightClass } from '../listing/row-layout'
import {
  toPermanentSourceControlRowOpenEvent,
  toSourceControlRowOpenEvent
} from '../listing/split-open'
import { taskFolderMemberEntries } from './task-folder-member-entries'
import { canPublishMember } from './task-folder-review-session'
import { useSourceControlScope } from './worktree-scope'
import { RepoGitGraphButton } from '../sync/repo-git-graph-button'

const NO_BRANCH_PATHS: ReadonlySet<string> = new Set()

type TaskFolderRepoCardProps = {
  route: TaskFolderSourceControlRoute
  taskFolderRoot: string
  /** The workspace's own checkout; its card opens the workspace's Git Graph tab. */
  anchorCheckoutPath: string
  isMac: boolean
  repo: MultiRepoRepositoryStatus
  showIncludeToggle: boolean
  included: boolean
  onToggleInclude: () => void
  defaultExpanded: boolean
  diffRefresh?: number
  onDiffPending?: (root: string, file: string, pending: boolean) => void
  selectionDisabled?: boolean
  stagedOnly?: boolean
  omitted?: ReadonlySet<string>
  onTogglePath?: (path: string) => void
  pushDisabled: boolean
  onPushAndPr: () => void
}

function statusDecorationColor(statusChar: string): string {
  if (statusChar === 'U') {
    return STATUS_COLORS.untracked
  }
  if (statusChar.includes('A')) {
    return STATUS_COLORS.added
  }
  if (statusChar.includes('D')) {
    return STATUS_COLORS.deleted
  }
  if (statusChar.includes('R')) {
    return STATUS_COLORS.renamed
  }
  return STATUS_COLORS.modified
}

export function TaskFolderRepoCard({
  route,
  taskFolderRoot,
  anchorCheckoutPath,
  isMac,
  repo,
  showIncludeToggle,
  included,
  onToggleInclude,
  defaultExpanded,
  selectionDisabled,
  stagedOnly,
  omitted,
  onTogglePath,
  pushDisabled,
  onPushAndPr
}: TaskFolderRepoCardProps): React.JSX.Element {
  const t = useTranslate()
  const placementWorkspaceId = useSourceControlScope()?.placementWorkspaceId ?? route.worktreeId
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null)
  const isExpanded = expandedOverride ?? defaultExpanded
  const branch =
    repo.branch ?? (!repo.error ? t('sourceControl.multiRepo.detachedHead', 'Detached HEAD') : null)
  const { basePath, entries } = useMemo(
    () => taskFolderMemberEntries({ taskFolderRoot, repo }),
    [taskFolderRoot, repo]
  )
  const flatEntriesByKey = useMemo(
    () => new Map(entries.map((item) => [item.key, item])),
    [entries]
  )
  const { activeOpenRowKeys, handleOpenDiff } = useSourceControlRowOpening({
    isMac,
    activeWorktreeId: route.worktreeId,
    worktreePath: basePath,
    flatEntriesByKey,
    visibleBranchPaths: NO_BRANCH_PATHS,
    branchSummary: null,
    // Why: member paths sit outside the workspace checkout, so an added Markdown file opens as a diff, not for editing.
    addedMarkdownAsDiff: true
  })
  return (
    <section>
      <div className="group/repo flex items-center gap-1.5 bg-muted/20 px-3 py-1.5 hover:bg-accent/40">
        {showIncludeToggle ? (
          <Checkbox
            size="sm"
            disabled={selectionDisabled}
            checked={included}
            onCheckedChange={() => onToggleInclude()}
            aria-label={t('sourceControl.multiRepo.includeRepo', 'Include {{name}} in batch', {
              name: repo.displayName
            })}
          />
        ) : null}
        <button
          type="button"
          aria-expanded={isExpanded}
          title={[repo.rootPath, branch].filter(Boolean).join(' · ')}
          onClick={() => setExpandedOverride(!isExpanded)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {isExpanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="flex min-w-0 flex-1 flex-col @min-[260px]:flex-row @min-[260px]:items-center @min-[260px]:gap-1.5">
            <span className="truncate text-xs font-semibold text-foreground">
              {repo.displayName}
            </span>
            {branch ? (
              <span
                title={branch}
                className="flex min-w-0 items-center gap-1 text-2xs text-muted-foreground @min-[260px]:max-w-1/2"
              >
                <span aria-hidden className="hidden @min-[260px]:inline">
                  ·
                </span>
                <span className="truncate">{branch}</span>
              </span>
            ) : null}
          </span>
        </button>

        {showIncludeToggle && !included ? (
          <span className="shrink-0 text-2xs text-muted-foreground">
            {t('sourceControl.multiRepo.excluded', 'Excluded')}
          </span>
        ) : null}

        {showIncludeToggle && canPublishMember(repo) && (
          <span className="opacity-0 transition-opacity group-hover/repo:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  // aria-disabled keeps keyboard focus (and focus-within visibility) when an action starts.
                  aria-disabled={pushDisabled}
                  className="aria-disabled:cursor-not-allowed"
                  onClick={pushDisabled ? undefined : onPushAndPr}
                  aria-label={t('sourceControl.multiRepo.pushPr', 'Push & PR')}
                >
                  <GitPullRequest className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="left">
                {t('sourceControl.multiRepo.pushPr', 'Push & PR')}
              </TooltipContent>
            </Tooltip>
          </span>
        )}

        <RepoGitGraphButton
          worktreeId={route.worktreeId}
          member={{ rootPath: repo.rootPath, displayName: repo.displayName }}
          anchorCheckoutPath={anchorCheckoutPath || undefined}
          placementWorkspaceId={placementWorkspaceId}
          repoError={repo.error}
          isMac={isMac}
        />

        <span className="min-w-4 shrink-0 rounded bg-muted px-1 text-center text-2xs font-medium tabular-nums text-muted-foreground">
          {repo.changes.length}
        </span>
      </div>

      {isExpanded && repo.error ? (
        <p className="select-text mx-3 my-2 border-l-2 border-status-warning-border pl-2 text-xs leading-relaxed text-muted-foreground wrap-anywhere">
          {repo.error}
        </p>
      ) : isExpanded ? (
        <div className="py-1">
          {repo.changes.length === 0 ? (
            <p className="px-3 py-1 text-2xs text-muted-foreground">
              {t('sourceControl.multiRepo.clean', 'Working tree clean')}
            </p>
          ) : (
            <ul>
              {repo.changes.map((change, index) => {
                const { key, entry } = entries[index]
                const isOpenFile = activeOpenRowKeys.has(key)
                const statusChar = change.untracked
                  ? 'U'
                  : change.staged && change.unstaged
                    ? `${change.indexStatus}${change.worktreeStatus}`
                    : change.staged
                      ? change.indexStatus
                      : change.worktreeStatus
                const fileName = basename(change.path)
                const parentDir = dirname(change.path)
                const dirHint = parentDir === '.' ? '' : parentDir
                return (
                  <li key={change.path}>
                    <div
                      className={cn(
                        'flex items-center gap-2 pl-7 pr-3 transition-colors',
                        getSourceControlRowHighlightClass(isOpenFile)
                      )}
                    >
                      {onTogglePath ? (
                        <Checkbox
                          size="sm"
                          aria-label={t(
                            'sourceControl.multiRepo.includeFile',
                            'Include {{path}} in commit',
                            { path: change.path }
                          )}
                          checked={
                            included && (stagedOnly ? change.staged : !omitted?.has(change.path))
                          }
                          disabled={!included || stagedOnly || selectionDisabled}
                          onCheckedChange={() => onTogglePath(change.path)}
                        />
                      ) : null}
                      <button
                        type="button"
                        title={change.path}
                        data-current={isOpenFile ? 'true' : undefined}
                        onClick={(event) => {
                          if (event.detail > 1) {
                            return
                          }
                          handleOpenDiff(entry, toSourceControlRowOpenEvent(event))
                        }}
                        onDoubleClick={(event) =>
                          handleOpenDiff(entry, toPermanentSourceControlRowOpenEvent(event))
                        }
                        className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
                      >
                        <FileTypeIcon filePath={change.path} className="size-3.5 shrink-0" />
                        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                          <span className="truncate text-xs text-foreground">{fileName}</span>
                          {dirHint ? (
                            <span className="truncate text-2xs text-muted-foreground/75">
                              {dirHint}
                            </span>
                          ) : null}
                        </span>
                        <span
                          className="shrink-0 font-mono text-2xs font-semibold"
                          style={{ color: statusDecorationColor(statusChar) }}
                        >
                          {statusChar}
                        </span>
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  )
}
