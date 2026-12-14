import { normalizePathForComparison } from './cross-platform-path'

/**
 * Identity key for distinct checkouts: no Unicode folding (canonically equivalent names stay apart);
 * case folds only on non-WSL Windows paths, since WSL tails are case-sensitive Linux paths.
 */
export function normalizeRuntimePathForIdentity(rawValue: string): string {
  return normalizePathForComparison(rawValue, false, false)
}
