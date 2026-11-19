// Sample PRs for checking the panel without real ones: the `demo` setting and src/panel.check.ts show them.
import type { PrList, ReviewPr } from './protocol'

export function samplePrList(now: number): PrList {
  const pr = (number: number, title: string): ReviewPr => ({
    repo: 'acme/web', number, title, url: `https://github.com/acme/web/pull/${number}`,
    author: 'octocat', updatedAt: new Date(now).toISOString()
  })
  return {
    prs: [
      pr(101, 'ログイン画面のバリデーションを直す'),
      pr(102, '注文履歴に絞り込みを足す'),
      pr(103, '決済の確認画面を作る'),
      pr(104, 'README を更新する')
    ],
    fetchedAt: now - 3 * 60_000,
    agents: {
      'acme/web#101': { state: 'working', unread: false },
      'acme/web#102': { state: 'permission', unread: true },
      'acme/web#103': { state: 'done', unread: true },
      'acme/web#104': { state: 'done', unread: false }
    }
  }
}
