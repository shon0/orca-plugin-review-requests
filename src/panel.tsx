import {
  atom, Badge, Callout, EmptyState, IconButton, List, ListItem, plugin, read, Row, set, Spinner, Stack, Text,
  type PanelContext
} from 'orca'
import type { AgentState, PrList, ReviewPr } from './protocol'

// Only states where the agent is still at it; done or idle shows nothing.
const AGENT_BADGES: Partial<Record<AgentState, { text: string; tone: 'accent' | 'warning' }>> = {
  working: { text: 'AI 実行中', tone: 'accent' },
  permission: { text: 'AI 許可待ち', tone: 'warning' }
}

const data = atom<PrList | null>(null)
const error = atom<string | null>(null)
const starting = atom<string | null>(null)

const keyOf = (pr: ReviewPr) => `${pr.repo}#${pr.number}`

async function load(refresh = false): Promise<void> {
  set(error, null)
  try {
    set(data, await plugin.request('prs.list', { refresh }, { timeoutMs: 60000 }))
  } catch (e) {
    set(error, `PR を取得できませんでした: ${(e as Error).message}`)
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
    set(error, `${keyOf(pr)} のセッションを作れませんでした: ${(e as Error).message}`)
  } finally {
    set(starting, null)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('prs.changed', (payload) => set(data, payload)))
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
      {fetched && <Text muted size="xs">最終更新 {new Date(fetched.fetchedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}</Text>}
      {message && <Callout tone="danger" icon="error">{message}</Callout>}
      {busy && <Spinner label={`${busy} のセッションを作成中`} />}
      {list === null ? (
        !message && <Spinner label="読み込み中" />
      ) : list.length === 0 ? (
        <EmptyState icon="check" title="レビュー依頼はありません" />
      ) : (
        <List label="レビュー依頼されている PR">
          {list.map((pr) => {
            const badge = AGENT_BADGES[fetched?.agents?.[keyOf(pr)] as AgentState]
            return (
              <ListItem
                title={`${pr.isDraft ? '[Draft] ' : ''}${pr.title}`}
                description={`${pr.repo}#${pr.number} · ${pr.author}`}
                icon="branch"
                disabled={busy !== null}
                onPress={() => start(pr)}
              >
                {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
              </ListItem>
            )
          })}
        </List>
      )}
    </Stack>
  )
}
