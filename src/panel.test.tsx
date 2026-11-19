import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { ReviewPr } from './protocol'

const pr: ReviewPr = { repo: 'a/b', number: 7, title: 'Fix it', url: 'https://x/7', author: 'me', isDraft: false, updatedAt: '2026-11-18T00:00:00Z' }

test('lists PRs and starts a session on press', async () => {
  const started: ReviewPr[] = []
  const refreshes: (boolean | undefined)[] = []
  const host = mockHost({
    requests: {
      'prs.list': ({ refresh }) => { refreshes.push(refresh); return { prs: [pr], fetchedAt: Date.now() } },
      'prs.start': (input) => { started.push(input); return { workspaceId: 'w1' } }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /最終更新/ }))
  await view.press({ label: 'Fix it' })
  assert.deepEqual(started, [pr])

  await view.press({ label: '再読み込み' })
  assert.deepEqual(refreshes, [false, true]) // opening uses the cached list; the button fetches

  assert.equal(view.find({ text: 'AI 実行中' }), null)
  await view.post('prs.changed', { prs: [pr], fetchedAt: Date.now(), agents: { 'a/b#7': 'working' } })
  assert.ok(view.find({ text: 'AI 実行中' }))

  await view.post('prs.changed', { prs: [], fetchedAt: Date.now() })
  assert.ok(view.find({ text: 'レビュー依頼はありません' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
