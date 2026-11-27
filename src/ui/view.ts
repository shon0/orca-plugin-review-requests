// The panel's markup, built as a string from a plain state; pure, so the tests check it without a browser.
// Every value from a PR is escaped. Controls say what they do with `data-act`.
import { keyOf, mineOf, needsYou, rowsOf, sectionsOf, stackNameOf, type PrRow } from '../rows.ts'
import type { MyPr } from '../protocol.ts'
import type { UiState } from './state.ts'

/** A state as main.ts holds it; the menu fields may be left out. */
export type ViewState = Omit<UiState, 'menu' | 'confirm'> & Partial<Pick<UiState, 'menu' | 'confirm'>>

const e = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// Lucide-style 24px stroke icons.
const PATHS = {
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  pr: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 8.5v7"/><path d="M18 15.5V9a3 3 0 0 0-3-3h-4"/><path d="m13 3-2 3 2 3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  repo: '<path d="M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2z"/><path d="M8 21h12"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  arrow: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>'
}
// GitHub's mark is filled, unlike the stroke icons above.
const GITHUB = '<svg class="icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>'
const icon = (name: keyof typeof PATHS, cls = 'icon') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`

/** "just now", "5m ago", "3h ago", "2d ago". */
export function ago(at: number, now: number): string {
  const m = Math.floor((now - at) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ago`
  return `${Math.floor(m / (24 * 60))}d ago`
}

function header(s: ViewState, now: number): string {
  const counts = s.list ? rowsOf(s.list) : []
  const n = (text: string) => counts.filter((r) => r.badge?.text === text).length
  const parts: string[] = [] // the counts of PRs sit on the Reviews and My PRs titles
  if (n('blocked')) parts.push(`<span class="tone-warning">${n('blocked')} blocked</span>`)
  if (n('unread')) parts.push(`<span class="tone-info">${n('unread')} unread</span>`)
  if (s.list) parts.push(`Updated ${ago(s.list.fetchedAt, now)}`)
  return `<header class="header">
    <div class="grow">
      <div class="title">${GITHUB}GitHub Review Requests</div>
      <div class="subtitle">${parts.join(' · ') || '&nbsp;'}</div>
    </div>
    <button class="icon-button" data-act="refresh" aria-label="再読み込み" title="再読み込み">${icon('refresh')}</button>
  </header>`
}

function card(row: PrRow, s: ViewState, now: number, index: number | null, parentListed: boolean): string {
  const { pr, badge } = row
  const busy = s.starting === keyOf(pr)
  const key = e(keyOf(pr))
  const open = s.menu === keyOf(pr)
  const comment = s.list?.comments?.[keyOf(pr)]
  // The title's button stretches over the whole card (.card-open::after), so the card opens the worktree
  // without holding the link and the menu inside a control; they sit above it.
  return `<li class="card tone-${badge?.tone ?? 'none'}${busy ? ' busy' : ''}${open ? ' active' : ''}">
    ${index === null ? '' : `<span class="step">${index}</span>`}
    <div class="grow">
      <button class="card-open" data-act="start" data-key="${key}" title="ワークスペースを開く"${s.starting ? ' disabled' : ''}>${e(pr.title)}</button>
      <div class="meta">
        <a class="meta-item link above" href="${e(pr.url)}" data-act="link" data-key="${key}">${icon('pr')}#${pr.number}</a>
        <span class="meta-item">${icon('user')}${e(pr.author)}</span>
        <span class="meta-item" title="${e(pr.updatedAt)}">${icon('clock')}${ago(Date.parse(pr.updatedAt), now)}</span>
        ${pr.approved ? `<span class="pill state tone-success">${icon('check')}Approve 済み</span>`
          : pr.reviewed ? `<span class="pill">${icon('check')}レビュー済み</span>` : ''}
        ${pr.parent && !parentListed ? `<span class="pill">${icon('layers')}#${pr.parent} の次</span>` : ''}
        ${badge ? `<span class="pill state tone-${badge.tone}">${e(badge.text)}</span>` : ''}
      </div>
      ${comment ? `<div class="comment" title="${e(comment)}">${icon('message')}<span class="truncate">${e(comment)}</span></div>` : ''}
    </div>
    <div class="anchor above">
      ${busy ? '<span class="spinner" role="status" aria-label="処理中"></span>' : ''}
      <button class="icon-button open" data-act="menu" data-key="${key}" aria-label="#${pr.number} のメニュー" aria-haspopup="menu" aria-expanded="${open}">${icon('more')}</button>
      ${open ? `<div class="popover" role="menu">
        <button class="menu-item" role="menuitem" data-act="browser" data-key="${key}">${icon('globe')}ブラウザで開く</button>
        <button class="menu-item" role="menuitem" data-act="browse" data-key="${key}"${s.starting ? ' disabled' : ''}>${icon('panel')}ワークツリー内のブラウザで開く</button>
        <div class="menu-rule" role="separator"></div>
        <button class="menu-item danger" role="menuitem" data-act="remove" data-key="${key}"${s.starting ? ' disabled' : ''}>${icon('trash')}${s.confirm ? 'もう一度押すと消します' : 'ワークツリーを消す'}</button>
      </div>` : ''}
    </div>
  </li>`
}

/** Your PR: opens in the browser, and its pills say what it waits on. */
function myCard(pr: MyPr, now: number): string {
  const key = e(keyOf(pr))
  const tone = needsYou(pr) ? 'warning' : pr.decision === 'APPROVED' ? 'success' : 'none'
  const warn = (text: string, name?: keyof typeof PATHS) => `<span class="pill state tone-warning">${name ? icon(name) : ''}${text}</span>`
  const pills = [
    pr.draft ? '<span class="pill">Draft</span>' : '',
    pr.decision === 'APPROVED' ? `<span class="pill state tone-success">${icon('check')}Approve 済み</span>`
      : pr.decision === 'CHANGES_REQUESTED' ? warn('修正依頼')
      : pr.draft ? '' : '<span class="pill">レビュー待ち</span>',
    pr.comments ? `<span class="pill" title="コメント ${pr.comments} 件">${icon('message')}${pr.comments}</span>` : '',
    pr.ci === 'FAILURE' || pr.ci === 'ERROR' ? warn('CI 失敗') : pr.ci === 'PENDING' || pr.ci === 'EXPECTED' ? '<span class="pill">CI 実行中</span>' : '',
    pr.conflict ? warn('コンフリクト') : ''
  ].join('')
  return `<li class="card tone-${tone}">
    <div class="grow">
      <button class="card-open" data-act="browser" data-key="${key}" title="ブラウザで開く">${e(pr.title)}</button>
      <div class="meta">
        <a class="meta-item link above" href="${e(pr.url)}" data-act="link" data-key="${key}">${icon('pr')}#${pr.number}</a>
        <span class="meta-item" title="${e(pr.updatedAt)}">${icon('clock')}${ago(Date.parse(pr.updatedAt), now)}</span>
        ${pills}
      </div>
    </div>
  </li>`
}

const repoSection = (repo: string, count: number, inner: string) => `<section class="repo">
      <h3 class="repo-title">${icon('repo')}<span class="grow truncate">${e(repo)}</span><span class="count">${count}</span></h3>
      ${inner}
    </section>`

/** A top-level part of the list: the reviews, or your own PRs. */
const part = (title: string, count: number, inner: string) => `<section class="part">
    <h2 class="part-title"><span class="grow truncate">${title}</span><span class="count">${count}</span></h2>
    ${inner}
  </section>`

function reviews(s: ViewState, list: NonNullable<ViewState['list']>, now: number): string {
  if (list.prs.length === 0) {
    return `<div class="empty">${icon('check', 'icon big')}
      <div class="empty-title">レビュー依頼はありません</div>
      <div class="subtitle">新しく依頼されると、ここに表示されます。</div>
    </div>`
  }
  return sectionsOf(list).map(({ repo, groups }) => repoSection(repo, groups.reduce((n, g) => n + g.rows.length, 0),
    groups.map(({ stack, rows }) => {
      const listed = (parent?: number) => rows.some((r) => r.pr.number === parent)
      const cards = rows.map((r, i) => card(r, s, now, stack ? i + 1 : null, listed(r.pr.parent))).join('')
      return stack
        ? `<div class="stack"><div class="stack-title">${icon('layers')}${e(stackNameOf(rows))}</div><ol class="cards">${cards}</ol></div>`
        : `<ul class="cards">${cards}</ul>`
    }).join(''))).join('')
}

/** Your PRs by repository, repositories in the order their first PR comes in mineOf. */
function mine(list: NonNullable<ViewState['list']>, now: number): string {
  const byRepo = new Map<string, MyPr[]>()
  for (const pr of mineOf(list)) byRepo.set(pr.repo, [...(byRepo.get(pr.repo) ?? []), pr])
  return [...byRepo].map(([repo, prs]) =>
    repoSection(repo, prs.length, `<ul class="cards">${prs.map((pr) => myCard(pr, now)).join('')}</ul>`)).join('')
}

function body(s: ViewState, now: number): string {
  if (s.list === null) return s.error ? '' : '<div class="skeleton" aria-label="読み込み中"><div></div><div></div><div></div></div>'
  const own = s.list.mine?.length ?? 0
  return part('Reviews', s.list.prs.length, reviews(s, s.list, now)) + (own ? part('My PRs', own, mine(s.list, now)) : '')
}

function callout(s: ViewState): string {
  if (!s.error) return ''
  return `<div class="callout" role="alert">${icon('alert')}
    <div class="grow">
      <div class="callout-title">${e(s.error.title)}</div>
      <div class="callout-detail">${e(s.error.detail)}</div>
      ${s.error.retry ? '<button class="button" data-act="refresh">再試行</button>' : ''}
    </div>
  </div>`
}

export function view(s: ViewState, now: number): string {
  return header(s, now) + callout(s) + `<main>${body(s, now)}</main>`
}
