// Sample PRs for checking the panel without real ones: the `demo` setting and src/panel.check.ts show them.
import type { MyPr, PrList, ReviewPr } from './protocol'

export function samplePrList(now: number): PrList {
  const pr = (number: number, title: string, repo = 'acme/web', parent?: number, hoursAgo = 0): ReviewPr => ({
    repo, number, ...(parent && { parent }), title, url: `https://github.com/${repo}/pull/${number}`,
    author: 'octocat', updatedAt: new Date(now - hoursAgo * 3_600_000).toISOString()
  })
  const mine = (base: ReviewPr, over: Partial<MyPr>): MyPr =>
    ({ ...base, author: 'me', draft: false, decision: 'REVIEW_REQUIRED', comments: 0, ci: null, conflict: false, ...over })
  return {
    prs: [
      pr(101, 'ログイン画面のバリデーションを直す'),
      pr(102, '注文履歴に絞り込みを足す', 'acme/web', undefined, 3),
      pr(103, '決済の API を足す', 'acme/api'),
      { ...pr(104, 'README を更新する', 'acme/api', undefined, 26), reviewed: true },
      { ...pr(107, 'ヘッダーの余白を直す', 'acme/web', undefined, 5), reviewed: true, approved: true },
      pr(106, '決済の API にテストを足す', 'acme/api', 105),
      pr(105, '決済の API の型を直す', 'acme/api', 103)
    ],
    mine: [
      mine(pr(201, 'カートの合計を税込みで出す', 'acme/web', undefined, 2), { decision: 'CHANGES_REQUESTED', comments: 5 }),
      mine(pr(202, '注文の CSV を書き出す', 'acme/api', undefined, 4), { decision: 'APPROVED', ci: 'SUCCESS' }),
      mine(pr(203, '在庫の API を足す', 'acme/api', undefined, 8), { ci: 'FAILURE', conflict: true }),
      mine(pr(204, '検索を速くする', 'acme/web', undefined, 30), { draft: true, ci: 'PENDING' })
    ],
    fetchedAt: now - 3 * 60_000,
    agents: {
      'acme/web#101': { state: 'working', unread: false },
      'acme/web#102': { state: 'permission', unread: true },
      'acme/api#103': { state: 'done', unread: true },
      'acme/api#104': { state: 'done', unread: false },
      'acme/web#107': { state: 'working', unread: false }
    },
    comments: {
      'acme/api#103': '指摘 3 件',
      'acme/api#104': '指摘なし',
      'acme/web#107': '指摘なし'
    }
  }
}
