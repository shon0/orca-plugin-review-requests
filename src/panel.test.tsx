import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { ReviewPr } from './protocol'

const pr: ReviewPr = { repo: 'a/b', number: 7, title: 'Fix it', url: 'https://x/7', author: 'me', isDraft: false, updatedAt: '2026-11-18T00:00:00Z' }

test('lists PRs and starts a session on press', async () => {
  const started: ReviewPr[] = []
  const host = mockHost({
    requests: {
      'prs.list': () => [pr],
      'prs.start': (input) => { started.push(input); return { workspaceId: 'w1' } }
    }
  })
  const view = await mount(panel, { host })
  await view.press({ label: 'Fix it' })
  assert.deepEqual(started, [pr])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
