import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { rowsOf, sectionsOf } from './panel'
import type { ReviewPr } from './protocol'

const pr: ReviewPr = { repo: 'a/b', number: 7, title: 'Fix it', url: 'https://x/7', author: 'me', updatedAt: '2026-11-18T00:00:00Z' }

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
  assert.equal(view.find({ type: 'Link' })?.props.href, 'https://x/7')
  await view.press({ label: '#7 のワークスペースを開く' })
  assert.deepEqual(started, [pr])

  await view.press({ label: '再読み込み' })
  assert.deepEqual(refreshes, [false, true]) // opening uses the cached list; the button fetches

  await view.post('prs.changed', { prs: [], fetchedAt: Date.now() })
  assert.ok(view.find({ type: 'EmptyState' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('offers a retry when the list fails to load', async () => {
  let calls = 0
  const host = mockHost({
    requests: {
      'prs.list': () => { calls++; if (calls === 1) throw new Error('gh failed'); return { prs: [], fetchedAt: Date.now() } }
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'gh failed' }))
  await view.post('prs.changed', { prs: [pr], fetchedAt: Date.now() })
  assert.equal(view.find({ text: 'gh failed' }), null) // a list arriving clears the load error
  calls = 0
  await view.press({ label: '再読み込み' })
  assert.ok(view.find({ text: 'gh failed' }))
  await view.press({ type: 'Button', text: '再試行' })
  assert.ok(view.find({ type: 'EmptyState' }))
  assert.equal(view.find({ text: 'gh failed' }), null)
  await view.unmount()
})

test('rows name the agent state in a badge, the ones that need you first', () => {
  const at = (number: number): ReviewPr => ({ ...pr, number })
  const rows = rowsOf({
    prs: [at(1), at(2), at(3), at(4), at(5), at(6)],
    fetchedAt: 0,
    agents: {
      'a/b#2': { state: 'done', unread: true },
      'a/b#3': { state: 'working', unread: false },
      'a/b#4': { state: 'permission', unread: false },
      'a/b#5': { state: 'done', unread: false }
    }
  })
  assert.deepEqual(rows.map((r) => [r.pr.number, r.badge?.text]), [[4, 'blocked'], [2, 'unread'], [3, 'running'], [1, undefined], [5, undefined], [6, undefined]])
})

test('groups rows by repository, only repositories with PRs, in first-row order', () => {
  const sections = sectionsOf({
    prs: [{ ...pr, repo: 'x/y', number: 1 }, { ...pr, number: 2 }, { ...pr, repo: 'x/y', number: 3 }],
    fetchedAt: 0,
    agents: { 'a/b#2': { state: 'permission', unread: false } }
  })
  assert.deepEqual(sections.map((s) => [s.repo, s.rows.map((r) => r.pr.number)]), [['a/b', [2]], ['x/y', [1, 3]]])
})
