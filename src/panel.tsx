import {
  atom, Badge, Button, Callout, EmptyState, IconButton, Link, List, ListItem, plugin, read, RelativeTime, Row, set, Skeleton,
  Spinner, Stack, Text,
  type PanelContext
} from 'orca'
import { ticketOf, type PrList, type ReviewPr } from './protocol'

type PrRow = { pr: ReviewPr; badge?: { text: string; tone: 'warning' | 'success' | 'neutral' }; rank: number }

/** A badge names the agent's state; Orca dots warning and success, so the two that wait on you stand out. Badged rows come first, newest first within a state. */
export function rowsOf(list: PrList): PrRow[] {
  const rowOf = (pr: ReviewPr): PrRow => {
    const status = list.agents?.[keyOf(pr)]
    if (status?.state === 'permission') return { pr, badge: { text: 'blocked', tone: 'warning' }, rank: 0 }
    if (status?.state === 'done' && status.unread) return { pr, badge: { text: 'unread', tone: 'success' }, rank: 1 }
    if (status?.state === 'working') return { pr, badge: { text: 'running', tone: 'neutral' }, rank: 2 }
    return { pr, rank: 3 }
  }
  return list.prs.map(rowOf).sort((a, b) => a.rank - b.rank) // stable, so the list's order stays within a rank
}

type Group = { stack: boolean; rows: PrRow[] }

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

const data = atom<PrList | null>(null)
// `retry`: the list failed to load, so the callout offers to load it again.
const error = atom<{ title: string; detail: string; retry?: boolean } | null>(null)
const starting = atom<string | null>(null)

const keyOf = (pr: ReviewPr) => `${pr.repo}#${pr.number}`

async function load(refresh = false): Promise<void> {
  set(error, null)
  try {
    set(data, await plugin.request('prs.list', { refresh }, { timeoutMs: 60000 }))
  } catch (e) {
    set(error, { title: 'PR の一覧を読み込めませんでした', detail: (e as Error).message, retry: true })
  }
}

async function start(pr: ReviewPr): Promise<void> {
  if (read(starting)) return
  set(starting, keyOf(pr))
  set(error, null)
  try {
    // Fetch, worktree creation and setup can take a while.
    await plugin.request('prs.start', pr, { timeoutMs: 120000 })
  } catch (e) {
    set(error, { title: `${keyOf(pr)} のセッションを作れませんでした`, detail: (e as Error).message })
  } finally {
    set(starting, null)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('prs.changed', (payload) => {
    set(data, payload)
    if (read(error)?.retry) set(error, null) // a list arrived after all, e.g. once a restarted worker polled
  }))
  void load()
}

export default function Panel() {
  const fetched = read(data)
  const list = fetched?.prs ?? null
  const busy = read(starting)
  const message = read(error)
  return (
    <Stack gap="sm">
      <Row justify="between">
        <Text weight="semibold">レビュー依頼 {list ? `(${list.length})` : ''}</Text>
        <IconButton icon="refresh" label="再読み込み" onPress={() => load(true)} />
      </Row>
      {fetched && (
        <Row gap="xs">
          <Text muted size="xs">最終更新</Text>
          <RelativeTime at={fetched.fetchedAt} muted />
        </Row>
      )}
      {message && (
        <Callout tone="danger" icon="error" title={message.title}>
          <Stack gap="sm">
            <Text>{message.detail}</Text>
            {message.retry && <Button icon="refresh" onPress={() => load(true)}>再試行</Button>}
          </Stack>
        </Callout>
      )}
      {busy && <Spinner label={`${busy} のセッションを作成中`} />}
      {list === null ? (
        !message && <Skeleton lines={3} label="読み込み中" />
      ) : list.length === 0 ? (
        <EmptyState icon="check" title="レビュー依頼はありません" description="新しく依頼されると、ここに表示されます。">
          <Button icon="refresh" onPress={() => load(true)}>再読み込み</Button>
        </EmptyState>
      ) : (
        <Stack gap="md">
          {sectionsOf(fetched!).map(({ repo, groups }) => (
            <Stack gap="xs">
              <Text size="xs" muted weight="semibold">{repo}</Text>
              {groups.map(({ stack, rows }) => (
                <Stack gap="xs">
                  {stack && <Text size="xs" muted>{stackNameOf(rows)}</Text>}
                  <List label={stack ? `${repo} の ${stackNameOf(rows)}` : `${repo} の PR`}>
                    {rows.map(({ pr, badge }, i) => (
                      // A pressable ListItem cannot hold a Link, so opening the workspace is its own button.
                      <ListItem title={stack ? `${i + 1}. ${pr.title}` : pr.title} icon="branch">
                        <Row justify="between">
                          <Row gap="xs">
                            <Link href={pr.url}>#{pr.number}</Link>
                            <Text muted size="xs">{pr.author}</Text>
                            {/* The bottom of a stack can sit on a PR not listed here, e.g. one you approved. */}
                            {pr.parent && !rows.some((r) => r.pr.number === pr.parent) && <Badge tone="neutral">{`#${pr.parent} の次`}</Badge>}
                            {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
                          </Row>
                          <IconButton
                            icon="agent"
                            label={`#${pr.number} のワークスペースを開く`}
                            disabled={busy !== null}
                            onPress={() => start(pr)}
                          />
                        </Row>
                      </ListItem>
                    ))}
                  </List>
                </Stack>
              ))}
            </Stack>
          ))}
        </Stack>
      )}
    </Stack>
  )
}
