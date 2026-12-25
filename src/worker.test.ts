import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as worker from './worker'
import { agentStatesOf, approvedBy, botHomeOf, botNameOf, commentsOf, fillPrompt, firstTabsToClose, joined, mergePrs, myPrOf, pickNew, prOf, remoteOf, workspaceNameOf } from './worker'

test('fills known placeholders and leaves unknown ones', () => {
  const pr = { repo: 'a/b', number: 7, title: 'T', url: 'https://x/7', author: 'me', updatedAt: '' }
  assert.equal(fillPrompt('{url} {repo}#{number} {branch} {nope}', pr, 'origin/pr/7'), 'https://x/7 a/b#7 origin/pr/7 {nope}')
})

test('reads the host and owner/repo from remote URLs', () => {
  assert.deepEqual(remoteOf('https://github.com/shon0/lab.git\n'), { host: 'github.com', repo: 'shon0/lab', ssh: false })
  assert.deepEqual(remoteOf('git@github.com:Acme/api.git'), { host: 'github.com', repo: 'acme/api', ssh: true })
  assert.deepEqual(remoteOf('https://github.com/a/b'), { host: 'github.com', repo: 'a/b', ssh: false })
  assert.deepEqual(remoteOf('git@github-work:a/b.git'), { host: 'github-work', repo: 'a/b', ssh: true })
  assert.deepEqual(remoteOf('github-work:a/b'), { host: 'github-work', repo: 'a/b', ssh: true })
  assert.deepEqual(remoteOf('ssh://git@ssh.github.com:443/a/b.git'), { host: 'ssh.github.com', repo: 'a/b', ssh: true })
  assert.deepEqual(remoteOf('git@github.com:123/b.git'), { host: 'github.com', repo: '123/b', ssh: true })
  assert.deepEqual(remoteOf('https://gitlab.com/a/b.git'), { host: 'gitlab.com', repo: 'a/b', ssh: false })
  assert.equal(remoteOf('/local/path/repo'), null)
  assert.equal(remoteOf('https://github.com/a'), null)
})

test('picks PRs not started or failed before, at most five', () => {
  const pr = (n: number) => ({ repo: 'a/b', number: n, title: '', url: '', author: '', updatedAt: '' })
  const prs = [1, 2, 3, 4, 5, 6, 7].map(pr)
  assert.deepEqual(pickNew(prs, new Set(['a/b#1', 'a/b#3'])).map((p) => p.number), [2, 4, 5, 6, 7])
  assert.deepEqual(pickNew(prs, new Set()).length, 5)
})

test('approved means my latest verdict is APPROVED', () => {
  const r = (login: string, state: string, submittedAt: string) => ({ author: { login }, state, submittedAt })
  assert.equal(approvedBy([r('me', 'APPROVED', '2026-01-02'), r('me', 'COMMENTED', '2026-01-03')], 'me'), true)
  assert.equal(approvedBy([r('me', 'APPROVED', '2026-01-01'), r('me', 'CHANGES_REQUESTED', '2026-01-02')], 'me'), false)
  assert.equal(approvedBy([r('other', 'APPROVED', '2026-01-01')], 'me'), false)
  assert.equal(approvedBy([], 'me'), false)
})

test('maps tracked PRs to their workspace agent status, skipping gone ones', () => {
  const ids = { 'a/b#1': 'w1', 'a/b#2': 'w2', 'a/b#3': 'gone' }
  const workspaces = [
    { id: 'w1', path: '/p1', status: { state: 'done' as const, unread: true, terminalCount: 1 } },
    { id: 'w2', path: '/p2' },
    { id: 'other', path: '/p3', status: { state: 'working' as const, unread: false } }
  ]
  assert.deepEqual(agentStatesOf(ids, workspaces), { 'a/b#1': { state: 'done', unread: true } })
})

test('maps tracked PRs to the comment on their worktree by path, skipping empty and gone ones', () => {
  const ids = { 'a/b#1': 'w1', 'a/b#2': 'w2', 'a/b#3': 'gone' }
  const workspaces = [{ id: 'w1', path: '/p1' }, { id: 'w2', path: '/p2' }]
  const worktrees = [{ path: '/p1', comment: ' 不具合 2・要件 1・テスト 0\n' }, { path: '/p2', comment: '' }, { path: '/p3', comment: 'other' }]
  assert.deepEqual(commentsOf(ids, workspaces, worktrees), { 'a/b#1': '不具合 2・要件 1・テスト 0' })
})

test('demo mode lists the sample PRs and starts nothing', async () => {
  const w = await mountWorker(worker, { host: mockHost({ settings: { demo: true, autoStart: true } }) })
  const list = await w.request('prs.list', { refresh: true })
  assert.deepEqual(list.prs.map((pr) => pr.number), [101, 102, 103, 104, 107, 106, 105])
  assert.deepEqual(list.agents?.['acme/web#101'], { state: 'working', unread: false })
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list) // Orca refuses an answer that is not plain JSON, as undefined
  assert.deepEqual(w.refusals, [])
  await w.deactivate()
})

test('merges reviewed PRs after dropping requested ones, newest first', () => {
  const pr = (n: number, updatedAt: string) => ({ repo: 'a/b', number: n, title: '', url: '', author: '', updatedAt })
  const merged = mergePrs([pr(1, '2026-01-01'), pr(2, '2026-01-03')], [pr(2, '2026-01-03'), pr(3, '2026-01-02')])
  assert.deepEqual(merged.map((p) => [p.number, p.reviewed]), [[2, undefined], [3, true], [1, undefined]])
})

test('names the workspace after the repository and the ticket ID that starts the title, else the PR number', () => {
  const pr = (title: string) => ({ repo: 'a/web', number: 7, title, url: '', author: '', updatedAt: '' })
  assert.equal(workspaceNameOf(pr('[ABC-2618] 確認画面を作る')), 'web_ABC-2618')
  assert.equal(workspaceNameOf(pr('ABC-2806 URL を削除する')), 'web_ABC-2806')
  assert.equal(workspaceNameOf(pr('Merge release into master')), 'web_7')
})

test('closes the first shell at once and setup only once quiet', () => {
  const now = 10 * 60_000
  const terminals = [
    { handle: 'a', title: 'Terminal 1', lastOutputAt: now },
    { handle: 'b', title: 'セットアップ', lastOutputAt: now - 60_000 },
    { handle: 'c', title: 'Terminal 2', lastOutputAt: 0 },
    { handle: 'd', title: 'web_7', worktreePath: '/w/web_7', lastOutputAt: now },
    { handle: 'e', title: 'web', worktreePath: '/w/web_7', lastOutputAt: now }
  ]
  assert.deepEqual(firstTabsToClose(terminals, now), ['a', 'd'])
  assert.deepEqual(firstTabsToClose(terminals, now + 60_000), ['a', 'b', 'd'])
})

test('a PR sits on the open non-Draft PR whose head is its base', () => {
  const node = (parents: { number: number; isDraft: boolean }[] | null) => ({
    number: 2, title: 'T', url: 'u', updatedAt: 'd', author: { login: 'me' }, repository: { nameWithOwner: 'a/b' },
    baseRef: parents && { associatedPullRequests: { nodes: parents } }
  })
  assert.equal(prOf(node([{ number: 1, isDraft: false }])).parent, 1)
  assert.equal(prOf(node([{ number: 1, isDraft: true }])).parent, undefined) // a feature-branch PR
  assert.equal(prOf(node(null)).parent, undefined) // base branch deleted
  assert.deepEqual(prOf(node([])), { repo: 'a/b', number: 2, title: 'T', url: 'u', author: 'me', updatedAt: 'd' })
})

test('reads your PR: comments in the conversation and threads, the last commit checks and a conflict', () => {
  const node = {
    number: 9, title: 'T', url: 'u', updatedAt: 'd', author: { login: 'me' }, repository: { nameWithOwner: 'a/b' },
    isDraft: true, reviewDecision: 'CHANGES_REQUESTED', mergeable: 'CONFLICTING',
    comments: { totalCount: 1 }, reviewThreads: { nodes: [{ comments: { totalCount: 2 } }, { comments: { totalCount: 3 } }] },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] }
  }
  const mine = myPrOf(node)
  assert.deepEqual([mine.draft, mine.decision, mine.comments, mine.ci, mine.conflict], [true, 'CHANGES_REQUESTED', 6, 'FAILURE', true])
  assert.equal(myPrOf({ ...node, commits: { nodes: [{ commit: { statusCheckRollup: null } }] }, mergeable: 'UNKNOWN' }).ci, null)
})

test('finds the bot by id or name, with or without the bot: prefix', () => {
  const bots = [{ id: 'f52f', name: 'Robo' }]
  for (const key of ['Robo', 'bot:Robo', 'f52f', 'bot:f52f']) assert.equal(botNameOf(bots, key), 'Robo')
  assert.equal(botNameOf(bots, 'robo'), undefined)
})

test("finds the named bot's home, not another bot's or a worktree", () => {
  const rows = [
    { worktreeId: 'a::/x', bot: 'Robo' },
    { worktreeId: 'folder:other', bot: 'Workspace cleanup', botHome: true },
    { worktreeId: 'folder:home', bot: 'Robo', botHome: true }
  ]
  assert.equal(botHomeOf(rows, 'Robo'), 'folder:home')
  assert.equal(botHomeOf(rows, 'nobody'), undefined)
})

test('a call made during a run joins it; a later call runs again', async () => {
  let runs = 0
  let finish = () => {}
  const run = joined(() => { runs++; return new Promise<void>((resolve) => { finish = resolve }) })
  const first = run()
  assert.equal(run(), first)
  assert.equal(runs, 1)
  finish()
  await first
  const second = run()
  assert.equal(runs, 2)
  finish()
  await second
})
