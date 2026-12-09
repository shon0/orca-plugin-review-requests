import { assert, test } from 'orca/testing'
import type { ReviewPr } from './protocol.ts'
import { groupsOf, rowsOf, sectionsOf, stackNameOf, mineOf } from './rows.ts'

const pr: ReviewPr = { repo: 'a/b', number: 7, title: 'Fix it', url: 'https://x/7', author: 'me', updatedAt: '2026-11-18T00:00:00Z' }

test('rows name the agent state in a badge, the ones that need you first', () => {
  const at = (number: number): ReviewPr => ({ ...pr, number })
  const rows = rowsOf({
    prs: [at(1), at(2), at(3), at(4), at(5), at(6), at(7), at(8)],
    fetchedAt: 0,
    agents: {
      'a/b#2': { state: 'done', unread: true },
      'a/b#3': { state: 'working', unread: false },
      'a/b#4': { state: 'permission', unread: false },
      'a/b#5': { state: 'done', unread: false },
      'a/b#6': { state: 'inactive', unread: true },
      'a/b#7': { state: 'working', unread: true },
      'a/b#8': { state: 'working', unread: false }
    },
    comments: { 'a/b#8': '不具合 0' }
  })
  assert.deepEqual(rows.map((r) => [r.pr.number, r.badge?.text]), [[4, 'blocked'], [2, 'unread'], [6, 'unread'], [7, 'unread'], [3, 'running'], [8, '見張り中'], [1, undefined], [5, undefined]])
})

test('groups rows by repository, only repositories with PRs, in first-row order', () => {
  const sections = sectionsOf({
    prs: [{ ...pr, repo: 'x/y', number: 1 }, { ...pr, number: 2 }, { ...pr, repo: 'x/y', number: 3 }],
    fetchedAt: 0,
    agents: { 'a/b#2': { state: 'permission', unread: false } }
  })
  assert.deepEqual(sections.map((s) => [s.repo, s.groups.flatMap((g) => g.rows.map((r) => r.pr.number))]), [['a/b', [2]], ['x/y', [1, 3]]])
})

test('groups a stack bottom first where its first row comes, and keeps lone PRs together', () => {
  const at = (number: number, parent?: number) => ({ pr: { ...pr, number, parent }, rank: 3 })
  // 3 sits on 2 on 1; 5 sits on 9, which is not listed; 6 and 7 are lone
  const groups = groupsOf([at(6), at(3, 2), at(7), at(5, 9), at(1), at(2, 1)])
  assert.deepEqual(groups.map((g) => [g.stack, g.rows.map((r) => r.pr.number)]), [[false, [6]], [true, [1, 2, 3]], [false, [7, 5]]])
})

test('names a stack after the ticket ID of its bottom PR, else its number', () => {
  const row = (title: string) => ({ pr: { ...pr, title }, rank: 3 })
  assert.equal(stackNameOf([row('[ABC-2835] 決済'), row('続き')]), 'Stacked PR - ABC-2835')
  assert.equal(stackNameOf([row('Fix it')]), 'Stacked PR - #7')
})

test('your PRs waiting on you come first, newest first within each', () => {
  const my = (number: number, updatedAt: string, over = {}) =>
    ({ ...pr, number, updatedAt, draft: false, decision: null, comments: 0, ci: null, conflict: false, ...over } as const)
  const mine = [my(1, '2026-01-03'), my(2, '2026-01-01', { conflict: true }), my(5, '2026-01-05', { comments: 3 }), my(3, '2026-01-02', { ci: 'FAILURE' }), my(4, '2026-01-04', { decision: 'APPROVED' })]
  assert.deepEqual(mineOf({ prs: [], fetchedAt: 0, mine: [...mine] }).map((p) => p.number), [3, 2, 5, 4, 1])
})
