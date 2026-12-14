import { expect, it } from 'vitest'
import { createEditorTabsStore } from '../editor-slice-test-harness'

// Multi-repo Source Control lists repos on other drives or shares under the same relative path.
it('keeps same-relative-path diffs of different files in their own tabs', () => {
  const store = createEditorTabsStore()
  const files = ['D:/ui/package.json', 'E:/ui/package.json', '//box/share/ui/package.json']
  const open = (filePath: string): void =>
    store.getState().openDiff('wt-1', filePath, 'ui/package.json', 'json', false)

  for (const filePath of [...files, ...files]) {
    open(filePath)
  }

  const tabs = store.getState().openFiles
  expect(tabs.map((tab) => tab.filePath)).toEqual(files)
  expect(new Set(tabs.map((tab) => tab.id)).size).toBe(files.length)

  // With the first file's tab closed, the others still reopen their own tabs.
  store.setState({ openFiles: tabs.slice(1) })
  open(files[1])
  expect(store.getState().openFiles.map((tab) => tab.filePath)).toEqual(files.slice(1))
})
