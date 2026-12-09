// The view is pure: each state renders to a string, checked here without a browser.
import { assert, test } from 'orca/testing'
import { samplePrList } from '../sample.ts'
import { ago, view } from './view.ts'

const NOW = 1_800_000_000_000

test('renders cards with state, age, reviewed and stack steps', () => {
  const html = view({ list: samplePrList(NOW), error: null, starting: null }, NOW)
  assert.match(html, /<div class="subtitle"><span class="tone-warning">1 blocked<\/span> · <span class="tone-info">1 unread<\/span> · Updated 3m ago/)
  assert.match(html, /data-act="start" data-key="acme\/web#101" title="ワークスペースを開く">ログイン画面/)
  assert.match(html, /3h ago/)
  assert.match(html, /1d ago<\/span>\s*<span class="pill">.*レビュー済み/) // #104 only
  assert.equal(html.match(/レビュー済み/g)?.length, 1)
  assert.match(html, /5h ago<\/span>\s*<span class="pill state tone-success">.*Approve 済み/) // #107 only, not also レビュー済み
  assert.match(html, /Stacked PR - #103/)
  assert.match(html, /<span class="step">3<\/span>/)
  assert.equal(html.includes('#103 の次'), false) // the parent is listed in the same stack
  assert.match(html, /class="comment" title="指摘 3 件"/)
  assert.equal(html.match(/class="comment"/g)?.length, 3) // only the PRs with a comment
  assert.match(html, />見張り中</) // #107: working with a comment
})

test('escapes PR values and disables every card while one starts', () => {
  const list = samplePrList(NOW)
  list.prs[0] = { ...list.prs[0], title: '<img src=x onerror=alert(1)>' }
  list.comments = { 'acme/web#101': '<img src=y>' }
  const html = view({ list, error: null, starting: 'acme/web#101' }, NOW)
  assert.equal(html.includes('<img'), false)
  assert.equal(html.match(/data-act="start"[^>]* disabled>/g)?.length, list.prs.length)
  assert.match(html, /class="spinner"/)
})

test('a card opens its worktree, and its menu opens the PR in a browser', () => {
  const closed = view({ list: samplePrList(NOW), error: null, starting: null }, NOW)
  assert.match(closed, /data-act="start" data-key="acme\/web#101"/)
  assert.equal(closed.includes('role="menu"'), false)
  const open = view({ list: samplePrList(NOW), error: null, starting: 'acme/api#104', menu: 'acme/web#101' }, NOW)
  assert.equal(open.match(/role="menu"/g)?.length, 1)
  assert.match(open, /data-act="browser" data-key="acme\/web#101">.*ブラウザで開く/)
  assert.match(open, /data-act="browse" data-key="acme\/web#101" disabled>/) // it may create the worktree, so it waits too
  assert.match(open, /data-act="remove" data-key="acme\/web#101" disabled>.*ワークツリーを消す/)
  const confirm = view({ list: samplePrList(NOW), error: null, starting: null, menu: 'acme/web#101', confirm: true }, NOW)
  assert.match(confirm, /もう一度押すと消します/)
})

test('shows a skeleton, an empty state, and an error with retry', () => {
  assert.match(view({ list: null, error: null, starting: null }, NOW), /class="skeleton"/)
  assert.match(view({ list: { prs: [], fetchedAt: NOW }, error: null, starting: null }, NOW), /レビュー依頼はありません/)
  const failed = view({ list: null, error: { title: 'PR の一覧を読み込めませんでした', detail: 'gh <failed>', retry: true }, starting: null }, NOW)
  assert.match(failed, /gh &lt;failed&gt;/)
  assert.match(failed, /data-act="refresh">再試行/)
  assert.equal(failed.includes('skeleton'), false)
})

test('ages read as minutes, hours and days', () => {
  assert.deepEqual([0, 5, 180, 3000].map((m) => ago(NOW - m * 60_000, NOW)), ['just now', '5m ago', '3h ago', '2d ago'])
})

test('your PRs sit in their own section and open in the browser', () => {
  const html = view({ list: samplePrList(NOW), error: null, starting: null }, NOW)
  const mine = html.slice(html.indexOf('My PRs'))
  assert.match(mine, /My PRs<\/span><span class="count">4<\/span>/)
  assert.match(html, /Reviews<\/span><span class="count">7<\/span>/)
  assert.match(mine, /acme\/web<\/span><span class="count">2<\/span>/) // grouped by repository, as the reviews are
  assert.match(mine, /data-act="browser" data-key="acme\/api#203" title="ブラウザで開く">/)
  assert.match(mine, /修正依頼.*title="コメント 5 件">.*5<\/span>/s)
  assert.match(mine, /CI 失敗.*コンフリクト/s)
  assert.match(mine, />Draft<.*CI 実行中/s)
  assert.equal(mine.includes('data-act="start"'), false)
  const empty = view({ list: { ...samplePrList(NOW), prs: [] }, error: null, starting: null }, NOW)
  assert.match(empty, /レビュー依頼はありません.*My PRs/s)
})
