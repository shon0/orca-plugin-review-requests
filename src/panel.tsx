import {
  atom, Callout, EmptyState, IconButton, List, ListItem, plugin, read, Row, set, Spinner, Stack, Text,
  type PanelContext
} from 'orca'
import type { ReviewPr } from './protocol'

const prs = atom<ReviewPr[] | null>(null)
const error = atom<string | null>(null)
const starting = atom<string | null>(null)

const keyOf = (pr: ReviewPr) => `${pr.repo}#${pr.number}`

async function load(refresh = false): Promise<void> {
  set(error, null)
  try {
    set(prs, await plugin.request('prs.list', { refresh }, { timeoutMs: 60000 }))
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
  ctx.subscriptions.push(plugin.on('prs.changed', (list) => set(prs, list)))
  void load()
}

export default function Panel() {
  const list = read(prs)
  const busy = read(starting)
  const message = read(error)
  return (
    <Stack gap="sm">
      <Row justify="between">
        <Text weight="semibold">レビュー依頼 {list ? `(${list.length})` : ''}</Text>
        <IconButton icon="refresh" label="再読み込み" onPress={() => load(true)} />
      </Row>
      {message && <Callout tone="danger" icon="error">{message}</Callout>}
      {busy && <Spinner label={`${busy} のセッションを作成中`} />}
      {list === null ? (
        !message && <Spinner label="読み込み中" />
      ) : list.length === 0 ? (
        <EmptyState icon="check" title="レビュー依頼はありません" />
      ) : (
        <List label="レビュー依頼されている PR">
          {list.map((pr) => (
            <ListItem
              title={`${pr.isDraft ? '[Draft] ' : ''}${pr.title}`}
              description={`${pr.repo}#${pr.number} · ${pr.author}`}
              icon="branch"
              disabled={busy !== null}
              onPress={() => start(pr)}
            />
          ))}
        </List>
      )}
    </Stack>
  )
}
