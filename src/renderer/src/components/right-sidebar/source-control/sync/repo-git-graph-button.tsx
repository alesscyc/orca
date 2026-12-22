import { useEffect, useMemo, useRef, useState } from 'react'
import { GitGraph } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useRuntimeHostStatusViewSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { resolveWorktreeOperationRoute } from '@/lib/workspace/ownership/worktree-operation-route'
import {
  gitGraphSupport,
  gitGraphUpdateMessage,
  openGitGraph,
  probeGitGraphSupport
} from '@/lib/source-control/graph/git-graph-tab'
import { gitGraphTarget, type GitGraphTarget } from '@/lib/source-control/graph/git-graph-target'
import type { GitWorkspaceMember } from '../../../../../../shared/editor/views/editor-tab-view-types'
import { toSourceControlRowOpenEvent } from '../listing/split-open'
import { resolveSourceControlSplitTargetGroupId } from '../listing/use-row-opening'

/** 'unreachable' when the host could not be asked; null while the first probe runs. */
type RepoGitGraphSupport = boolean | 'unreachable' | null

function useRepoGitGraphSupport(target: GitGraphTarget): [RepoGitGraphSupport, () => void] {
  const { worktreeId } = target
  // A primitive selection: other store publications don't rerender the card.
  const environmentId = useAppStore(
    (state) => resolveWorktreeOperationRoute(state, worktreeId)?.runtimeEnvironmentId ?? null
  )
  const hostStatus = useRuntimeHostStatusViewSelector(environmentId, (entry) => entry)
  const key = JSON.stringify([worktreeId, target.member?.rootPath])
  const [probe, setProbe] = useState<{ key: string; support: RepoGitGraphSupport }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    setProbe({ key, support: gitGraphSupport(target.worktreeId, undefined, target.member) })
    void probeGitGraphSupport(target.worktreeId, undefined, target.member).then(
      (support) => live && setProbe({ key, support }),
      () => live && setProbe({ key, support: 'unreachable' })
    )
    return () => {
      live = false
    }
  }, [key, target, hostStatus, attempt])
  return [probe?.key === key ? probe.support : null, () => setAttempt((n) => n + 1)]
}

/** Opens one repository card's Git Graph; the anchor checkout opens the workspace's own graph tab. */
export function RepoGitGraphButton({
  worktreeId,
  member,
  anchorCheckoutPath,
  placementWorkspaceId,
  repoError,
  isMac
}: {
  /** The workspace that owns the repository. */
  worktreeId: string
  member: GitWorkspaceMember
  anchorCheckoutPath?: string
  /** The workspace showing the card, where the tab opens. */
  placementWorkspaceId: string
  repoError?: string
  isMac: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { rootPath, displayName } = member
  const target = useMemo(
    () => gitGraphTarget(worktreeId, { rootPath, displayName }, anchorCheckoutPath),
    [worktreeId, rootPath, displayName, anchorCheckoutPath]
  )
  const [support, retryProbe] = useRepoGitGraphSupport(target)
  // The ref stops a second click before React re-renders the disabled state.
  const openingRef = useRef(false)
  const [opening, setOpening] = useState(false)
  const label = t('gitGraph.openForRepo', 'Open Git Graph for {{name}}', { name: displayName })
  // An unreachable host stays clickable: the click asks it again.
  const disabled = Boolean(repoError) || (support !== true && support !== 'unreachable') || opening
  const tooltip = repoError
    ? t('gitGraph.repoError', "Can't open the Git Graph while this repository has an error")
    : support === false
      ? gitGraphUpdateMessage(target.worktreeId, t, undefined, target.member)
      : support === 'unreachable'
        ? t('gitGraph.hostUnreachable', "Couldn't reach this repository's host. Click to retry.")
        : t('gitGraph.title', 'Git Graph')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost-inset"
          size="icon-xs"
          className="aria-disabled:cursor-default"
          aria-disabled={disabled || undefined}
          aria-label={label}
          data-testid="multi-repo-git-graph-button"
          onClick={(event) => {
            event.stopPropagation()
            if (disabled || openingRef.current) {
              event.preventDefault()
              return
            }
            if (support === 'unreachable') {
              retryProbe()
              return
            }
            openingRef.current = true
            setOpening(true)
            const openEvent = toSourceControlRowOpenEvent(event)
            void openGitGraph(
              target.worktreeId,
              () => resolveSourceControlSplitTargetGroupId(placementWorkspaceId, openEvent, isMac),
              placementWorkspaceId,
              undefined,
              target.member
            )
              .catch((error: unknown) => {
                toast.error(error instanceof Error ? error.message : String(error))
              })
              .finally(() => {
                openingRef.current = false
                setOpening(false)
              })
          }}
        >
          <GitGraph className="size-3" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">{tooltip}</TooltipContent>
    </Tooltip>
  )
}
