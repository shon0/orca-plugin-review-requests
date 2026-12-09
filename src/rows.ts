// How the panel orders and groups PRs; pure, so the tests check it without a frame.
import { ticketOf, type MyPr, type PrList, type ReviewPr } from './protocol.ts'

export type Badge = { text: string; tone: 'warning' | 'info' | 'neutral' }
export type PrRow = { pr: ReviewPr; badge?: Badge; rank: number }

export const keyOf = (pr: ReviewPr) => `${pr.repo}#${pr.number}`

/** A badge names the agent's state; the two that wait on you stand out. Badged rows come first, newest first within a state. */
export function rowsOf(list: PrList): PrRow[] {
  const rowOf = (pr: ReviewPr): PrRow => {
    const status = list.agents?.[keyOf(pr)]
    if (status?.state === 'permission') return { pr, badge: { text: 'blocked', tone: 'warning' }, rank: 0 }
    // Not only 'done': workspace.list reports a finished chat agent as 'inactive', still unread.
    if (status?.unread) return { pr, badge: { text: 'unread', tone: 'info' }, rank: 1 }
    // Before 'working': an agent watching a PR in the background stays working after its report is unread.
    // A worktree comment means the first review is done, so a still-working agent is watching the PR for pushes.
    if (status?.state === 'working') return { pr, badge: { text: list.comments?.[keyOf(pr)] ? '見張り中' : 'running', tone: 'neutral' }, rank: 2 }
    return { pr, rank: 3 }
  }
  return list.prs.map(rowOf).sort((a, b) => a.rank - b.rank) // stable, so the list's order stays within a rank
}

export type Group = { stack: boolean; rows: PrRow[] }

/** Rows split into stacks (PRs linked by `parent`, bottom first) and runs of lone PRs, each where its first row comes. */
export function groupsOf(rows: PrRow[]): Group[] {
  const byNumber = new Map(rows.map((r) => [r.pr.number, r]))
  const chainOf = (row: PrRow): number[] => { // the row's listed ancestors and itself, bottom first
    const chain = [row.pr.number]
    for (let p = row.pr.parent; p && byNumber.has(p) && !chain.includes(p); p = byNumber.get(p)!.pr.parent) chain.unshift(p)
    return chain
  }
  const stacks = new Map<number, PrRow[]>() // by bottom PR
  for (const row of rows) { const [bottom] = chainOf(row); stacks.set(bottom, [...(stacks.get(bottom) ?? []), row]) }
  const groups: Group[] = []
  for (const members of stacks.values()) {
    const stack = members.length > 1
    const sorted = stack ? [...members].sort((a, b) => chainOf(a).length - chainOf(b).length) : members
    const last = groups.at(-1)
    if (!stack && last && !last.stack) last.rows.push(...sorted)
    else groups.push({ stack, rows: sorted })
  }
  return groups
}

/** "Stacked PR - <ticket ID of the bottom PR>", or its number when its title has none. */
export const stackNameOf = (rows: PrRow[]) => `Stacked PR - ${ticketOf(rows[0].pr.title) ?? `#${rows[0].pr.number}`}`

/** rowsOf grouped by repository, repositories in the order their first row comes, each split by groupsOf. */
export function sectionsOf(list: PrList): { repo: string; groups: Group[] }[] {
  const byRepo = new Map<string, PrRow[]>()
  for (const row of rowsOf(list)) byRepo.set(row.pr.repo, [...(byRepo.get(row.pr.repo) ?? []), row])
  return [...byRepo].map(([repo, rows]) => ({ repo, groups: groupsOf(rows) }))
}

/** Whether your PR waits on you: changes requested, checks failed or a conflict. */
export const needsYou = (pr: MyPr) =>
  pr.decision === 'CHANGES_REQUESTED' || pr.ci === 'FAILURE' || pr.ci === 'ERROR' || pr.conflict

/** Your PRs, the ones waiting on you first, newest first within each. */
export const mineOf = (list: PrList): MyPr[] => [...(list.mine ?? [])]
  .sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)) || b.updatedAt.localeCompare(a.updatedAt))
