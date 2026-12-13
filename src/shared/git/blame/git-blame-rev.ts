/** False for revisions git could read as an option or split into a second argument. */
export function isValidGitBlameRev(rev: string): boolean {
  // oxlint-disable-next-line no-control-regex -- control characters are exactly what is refused
  return rev.length > 0 && !rev.startsWith('-') && !/[\s\u0000-\u001f\u007f-\u009f]/.test(rev)
}
