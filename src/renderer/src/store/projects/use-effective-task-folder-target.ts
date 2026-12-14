import { useMemo } from 'react'
import { useAppStore } from '@/store'
import type { EffectiveTaskFolderTarget } from '../../../../shared/project/task-folder/effective-task-folder-target'
import { effectiveTaskFolderTargetFromState } from './effective-task-folder-target'

type TaskFolderWorkspace = Parameters<typeof effectiveTaskFolderTargetFromState>[1]

/** Stable across renders until the workspace or the repo/project catalog changes. */
export function useEffectiveTaskFolderTarget(
  workspace: TaskFolderWorkspace | null | undefined
): EffectiveTaskFolderTarget | null {
  const repos = useAppStore((s) => s.repos)
  const projects = useAppStore((s) => s.projects)
  const projectHostSetups = useAppStore((s) => s.projectHostSetups)
  return useMemo(
    () => effectiveTaskFolderTargetFromState({ repos, projects, projectHostSetups }, workspace),
    [repos, projects, projectHostSetups, workspace]
  )
}
