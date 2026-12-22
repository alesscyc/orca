import { resolveOwnerOfRoute } from '../../workspace/ownership/resolve-owner'
import { useMemo } from 'react'
import { useShallow } from '@/store/shallow'
import { captureWorktreeOperationGenerationSnapshot } from '../../workspace/ownership/worktree-operation-generation'
import { useAppStore } from '@/store/index'
import {
  sourceControlTabRouteConflicts,
  sourceControlTabScope,
  type SourceControlTabState
} from '../source-control-tab-scope'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import {
  resolveWorktreeOperationRoute,
  resolveWorktreeOperationRouteForHost,
  type WorktreeOperationRoute
} from '../../workspace/ownership/worktree-operation-route'
import { openWorkspaceEditorItem } from '@/store/slices/editor/tabs/workspace-editor-item'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import {
  GIT_GRAPH_TAB_CAPABILITY,
  GIT_GRAPH_WORKSPACE_MEMBER_CAPABILITY
} from '../../../../../shared/source-control/runtime/git-graph-capabilities'
import type { GitWorkspaceMember } from '../../../../../shared/editor/views/editor-tab-view-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { RuntimeCapability } from '../../../../../shared/remote-runtime/protocol/protocol-version'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RuntimeGitContext } from '@/runtime/source-control/git/runtime-git-client-context'
import { gitGraphTabIdentity } from './git-graph-target'
import { readCachedRuntimeEnvironmentCapability } from '@/runtime/rpc/compatibility/runtime-compatibility-cache'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import {
  getSshTargetIdForExecutionHost,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

export function gitGraphScopeInputs(state: ReturnType<typeof useAppStore.getState>) {
  return {
    repos: state.repos,
    worktreesByRepo: selectWorktreesByRepo(state),
    detectedWorktreesByRepo: selectDetectedWorktreesByRepo(state),
    folderWorkspaces: selectFolderWorkspaces(state),
    projectGroups: state.projectGroups,
    settings: state.settings,
    runtimeEnvironments: state.runtimeEnvironments,
    runtimeEnvironmentCatalogHydrated: state.runtimeEnvironmentCatalogHydrated,
    removedRuntimeEnvironmentIds: state.removedRuntimeEnvironmentIds,
    restoredRuntimeHostIdByWorkspaceSessionKey: state.restoredRuntimeHostIdByWorkspaceSessionKey,
    activeWorktreeId: state.activeWorktreeId,
    activeWorkspaceExecutionHostId: state.activeWorkspaceExecutionHostId
  }
}

export function useGitGraphScope(
  worktreeId: string,
  executionHostId?: ExecutionHostId,
  member?: GitWorkspaceMember
) {
  const inputs = useAppStore(useShallow(gitGraphScopeInputs))
  const memberRoot = member?.rootPath
  const memberName = member?.displayName
  return useMemo(
    () =>
      gitGraphScope(
        worktreeId,
        inputs,
        executionHostId,
        memberRoot === undefined ? undefined : { rootPath: memberRoot, displayName: memberName! }
      ),
    [worktreeId, inputs, executionHostId, memberRoot, memberName]
  )
}

export type GitGraphScope = {
  /** The repository the graph reads: the workspace's checkout, or a member repository's root. */
  worktree: Pick<Worktree, 'id' | 'path' | 'repoId' | 'pushTarget'>
  route: WorktreeOperationRoute
  isTwin: boolean
  connectionId: string | null
  target: RuntimeClientTarget
  member?: GitWorkspaceMember
  /** How every Git call of this graph addresses its repository. */
  gitContext: RuntimeGitContext
}

export function gitGraphScope(
  worktreeId: string,
  state: SourceControlTabState = useAppStore.getState(),
  executionHostId?: ExecutionHostId,
  member?: GitWorkspaceMember
): GitGraphScope | null {
  if (member) {
    const route = executionHostId
      ? resolveWorktreeOperationRouteForHost(state, worktreeId, executionHostId)
      : resolveWorktreeOperationRoute(state, worktreeId)
    if (!route) {
      return null
    }
    const owner = resolveOwnerOfRoute(state, worktreeId, route)
    if (owner.kind !== 'resolved') {
      return null
    }
    const connectionId = getSshTargetIdForExecutionHost(owner.owner.at)
    const target = runtimeTargetForOwnerEnvironment(route.runtimeEnvironmentId)
    // A member repo's graph belongs to its workspace, which may be a plain folder or a folder project.
    const worktree = { id: worktreeId, path: member.rootPath, repoId: '' }
    return {
      worktree,
      route,
      isTwin: false,
      connectionId,
      target,
      member,
      gitContext: {
        target,
        worktreeId,
        worktreePath: member.rootPath,
        connectionId: connectionId ?? undefined,
        memberRootPath: member.rootPath
      }
    }
  }
  const scope = sourceControlTabScope(state, worktreeId, executionHostId)
  if (!scope) {
    return null
  }
  const { worktree, route } = scope
  const owner = resolveOwnerOfRoute(state, worktreeId, route)
  if (owner.kind !== 'resolved') {
    return null
  }
  const connectionId = getSshTargetIdForExecutionHost(owner.owner.at)
  const target = runtimeTargetForOwnerEnvironment(route.runtimeEnvironmentId)
  return {
    worktree,
    route,
    isTwin: scope.isTwin,
    connectionId,
    target,
    gitContext: {
      target,
      worktreeId,
      worktreePath: worktree.path,
      connectionId: connectionId ?? undefined
    }
  }
}

function gitGraphCapabilities(member?: GitWorkspaceMember): RuntimeCapability[] {
  return member
    ? [GIT_GRAPH_TAB_CAPABILITY, GIT_GRAPH_WORKSPACE_MEMBER_CAPABILITY]
    : [GIT_GRAPH_TAB_CAPABILITY]
}

export function gitGraphSupport(
  worktreeId: string,
  executionHostId?: ExecutionHostId,
  member?: GitWorkspaceMember
): boolean | null {
  const scope = gitGraphScope(worktreeId, useAppStore.getState(), executionHostId, member)
  if (!scope) {
    return null
  }
  if (scope.target.kind === 'local') {
    return true
  }
  const environmentId = scope.target.environmentId
  const cached = gitGraphCapabilities(member).map((capability) =>
    readCachedRuntimeEnvironmentCapability(environmentId, capability)
  )
  return cached.includes(false) ? false : cached.includes(null) ? null : true
}

export async function probeGitGraphSupport(
  worktreeId: string,
  executionHostId?: ExecutionHostId,
  member?: GitWorkspaceMember
): Promise<boolean | null> {
  const scope = gitGraphScope(worktreeId, useAppStore.getState(), executionHostId, member)
  if (!scope) {
    return null
  }
  if (scope.target.kind === 'local') {
    return true
  }
  const environmentId = scope.target.environmentId
  const probes = await Promise.all(
    gitGraphCapabilities(member).map((capability) =>
      runtimeEnvironmentSupportsCapability(environmentId, capability)
    )
  )
  return probes.every(Boolean)
}

export function gitGraphUpdateMessage(
  worktreeId: string,
  t: Translate = translate,
  executionHostId?: ExecutionHostId,
  member?: GitWorkspaceMember
): string {
  const scope = gitGraphScope(worktreeId, useAppStore.getState(), executionHostId, member)
  const state = useAppStore.getState()
  const environmentId =
    scope?.target.kind === 'environment' ? scope.target.environmentId : undefined
  const environment =
    scope?.target.kind === 'environment'
      ? state.runtimeEnvironments?.find((entry) => entry.id === environmentId)
      : undefined
  return t('gitGraph.updateHost', 'Update Orca on {{host}} to open the Git Graph', {
    host: environment?.name ?? scope?.route.executionHostId ?? ''
  })
}

export async function openGitGraph(
  worktreeId: string,
  // Lazy so a split is created only when a new tab actually opens.
  resolveTargetGroupId?: () => string | undefined,
  /** The workspace showing the tab, e.g. a folder workspace whose repo card owns this worktree. */
  placementWorkspaceId: string = worktreeId,
  executionHostId?: ExecutionHostId,
  /** A member repository of the workspace; normalize with `gitGraphTarget` so the anchor reuses the workspace's tab. */
  member?: GitWorkspaceMember
): Promise<void> {
  const supported = await probeGitGraphSupport(worktreeId, executionHostId, member)
  if (!supported) {
    return
  }
  const scope = gitGraphScope(worktreeId, useAppStore.getState(), executionHostId, member)
  if (!scope) {
    return
  }
  const state = useAppStore.getState()
  const identity = gitGraphTabIdentity({ worktreeId, member })
  const id = identity.tabId
  const label = identity.title
  const existing = state.openFiles.find((file) => file.id === id)
  if (existing) {
    if (sourceControlTabRouteConflicts(existing, scope)) {
      return
    }
    const placementHasTab =
      state.unifiedTabsByWorktree?.[placementWorkspaceId]?.some(
        (tab) => tab.contentType === 'git-graph' && tab.entityId === id
      ) ?? false
    const targetGroupId = placementHasTab ? undefined : resolveTargetGroupId?.()
    // Why: the resolver may create the split group, so read state after it runs.
    openWorkspaceEditorItem(
      useAppStore.getState(),
      id,
      placementWorkspaceId,
      label,
      'git-graph',
      undefined,
      targetGroupId
    )
    return
  }
  state.openFile(
    {
      filePath: id,
      relativePath: label,
      worktreeId,
      runtimeEnvironmentId: scope.route.runtimeEnvironmentId,
      language: 'plaintext',
      ...(member ? { gitMember: member } : {}),
      operationProvenance: {
        generation: captureWorktreeOperationGenerationSnapshot(scope.route),
        ownershipProjection: 'explicit'
      },
      mode: 'git-graph'
    },
    { reopenId: id, preview: false, targetGroupId: resolveTargetGroupId?.(), placementWorkspaceId }
  )
}
