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
import { useSourceControlScope } from './worktree-scope'
import { RepoGitGraphButton } from '../sync/repo-git-graph-button'

const NO_BRANCH_ROW_KEYS: readonly string[] = []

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
  pushDisabled,
  onPushAndPr
}: TaskFolderRepoCardProps): React.JSX.Element {
  const t = useTranslate()
  const placementWorkspaceId = useSourceControlScope()?.placementWorkspaceId ?? route.worktreeId
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null)
  const isExpanded = expandedOverride ?? defaultExpanded
  const { basePath, entries } = useMemo(
    () => taskFolderMemberEntries({ taskFolderRoot, repo }),
    [taskFolderRoot, repo]
  )
  const { activeOpenRowKeys, handleOpenDiff } = useSourceControlRowOpening({
    isMac,
    activeWorktreeId: route.worktreeId,
    worktreePath: basePath,
    visibleSelectionEntries: entries,
    visibleBranchRowKeys: NO_BRANCH_ROW_KEYS,
    branchSummary: null,
    // Why: member paths sit outside the workspace checkout, so an added Markdown file opens as a diff, not for editing.
    addedMarkdownAsDiff: true
  })

  return (
    <section className={cn('transition-opacity', showIncludeToggle && !included && 'opacity-50')}>
      <div className="group/repo flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-accent/40">
        {showIncludeToggle ? (
          <Checkbox
            checked={included}
            onCheckedChange={() => onToggleInclude()}
            aria-label={t('sourceControl.multiRepo.includeRepo', 'Include {{name}} in batch', {
              name: repo.displayName
            })}
          />
        ) : null}
        <button
          type="button"
          onClick={() => setExpandedOverride(!isExpanded)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {isExpanded ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-xs font-semibold text-foreground">{repo.displayName}</span>
          {repo.branch ? (
            <span className="truncate font-mono text-2xs text-muted-foreground">{repo.branch}</span>
          ) : null}
        </button>

        {showIncludeToggle && !included ? (
          <span className="shrink-0 text-2xs text-muted-foreground">
            {t('sourceControl.multiRepo.excluded', 'Excluded')}
          </span>
        ) : null}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={pushDisabled}
              onClick={onPushAndPr}
              aria-label={t('sourceControl.multiRepo.pushPr', 'Push & PR')}
            >
              <GitPullRequest className="size-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">
            {t('sourceControl.multiRepo.pushPr', 'Push & PR')}
          </TooltipContent>
        </Tooltip>

        <RepoGitGraphButton
          worktreeId={route.worktreeId}
          member={{ rootPath: repo.rootPath, displayName: repo.displayName }}
          anchorCheckoutPath={anchorCheckoutPath || undefined}
          placementWorkspaceId={placementWorkspaceId}
          repoError={repo.error}
          isMac={isMac}
        />

        <span className="min-w-4 shrink-0 text-right text-2xs font-medium tabular-nums text-muted-foreground">
          {repo.changes.length}
        </span>
      </div>

      {isExpanded ? (
        <div className="pb-1.5">
          {repo.error ? (
            <p className="px-3 py-1 text-2xs text-destructive wrap-anywhere">{repo.error}</p>
          ) : repo.changes.length === 0 ? (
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
                    <button
                      type="button"
                      data-current={isOpenFile ? 'true' : undefined}
                      onClick={(event) => handleOpenDiff(entry, toSourceControlRowOpenEvent(event))}
                      onDoubleClick={(event) =>
                        handleOpenDiff(entry, toPermanentSourceControlRowOpenEvent(event))
                      }
                      className={cn(
                        'flex w-full items-center gap-2 px-3 py-1 text-left transition-colors',
                        getSourceControlRowHighlightClass(isOpenFile)
                      )}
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
