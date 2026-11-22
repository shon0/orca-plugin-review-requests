// The panel's one script with side effects: holds the state, draws it with view.ts, and talks to the worker.
// What a click does is decided in state.ts.
import type { ReviewPr } from '../protocol.ts'
import { keyOf } from '../rows.ts'
import { closeMenu, initialState, onAct, type Effect, type Method } from './state.ts'
import { view } from './view.ts'

const state = initialState()
const app = document.getElementById('app')!

/** Redraws everything, then puts the focus back on the same control (same data-act and data-key), if it is still there. */
function render(focus?: string): void {
  const el = document.activeElement as HTMLElement | null
  const selector = focus ?? (el && app.contains(el) && el.dataset.act
    ? `[data-act="${el.dataset.act}"]${el.dataset.key ? `[data-key="${CSS.escape(el.dataset.key)}"]` : ''}`
    : null)
  app.innerHTML = view(state, Date.now())
  if (selector) app.querySelector<HTMLElement>(selector)?.focus()
}

async function load(refresh = false): Promise<void> {
  state.error = null
  render()
  try {
    state.list = await orca.plugin.request('prs.list', { refresh }, { timeoutMs: 60000 })
  } catch (err) {
    state.error = { title: 'PR の一覧を読み込めませんでした', detail: (err as Error).message, retry: true }
  }
  render()
}

const FAILED: Record<Method, string> = {
  'prs.start': 'のセッションを作れませんでした',
  'prs.browse': 'をワークツリー内のブラウザで開けませんでした',
  'prs.remove': 'のワークツリーを消せませんでした'
}

async function request(method: Method, pr: ReviewPr): Promise<void> {
  state.starting = keyOf(pr)
  state.error = null
  render()
  try {
    // Fetch, worktree creation and setup can take a while.
    await orca.plugin.request(method, pr, { timeoutMs: 120000 })
  } catch (err) {
    state.error = { title: `${keyOf(pr)} ${FAILED[method]}`, detail: (err as Error).message }
  } finally {
    state.starting = null
    render()
  }
}

function openExternal(url: string): void {
  orca.shell?.openExternal(url).catch((err: unknown) => {
    state.error = { title: 'リンクを開けませんでした', detail: (err as Error).message }
    render()
  })
}

function runEffect(effect: Effect): void {
  if (effect.kind === 'load') void load(true)
  else if (effect.kind === 'external') openExternal(effect.url)
  else void request(effect.method, effect.pr)
}

app.addEventListener('click', (event) => {
  const clicked = event.target as HTMLElement
  const target = clicked.closest<HTMLElement>('[data-act]')
  if (target?.dataset.act === 'link') event.preventDefault() // the frame cannot navigate; Orca opens it in the browser
  const wasOpen = state.menu
  const effect = onAct(state, target?.dataset.act, target?.dataset.key, !!clicked.closest('.popover, [data-act="menu"]'))
  // A menu that just opened takes the focus, so the keyboard can go on into it.
  render(state.menu && state.menu !== wasOpen ? '.popover .menu-item' : undefined)
  if (effect) runEffect(effect)
})

app.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !state.menu) return
  const key = state.menu
  closeMenu(state)
  render(`[data-act="menu"][data-key="${CSS.escape(key)}"]`)
})

orca.plugin.on('prs.changed', (payload) => {
  state.list = payload
  if (state.error?.retry) state.error = null // a list arrived after all, e.g. once a restarted worker polled
  render()
})
setInterval(() => render(), 60_000) // ages ("5m ago") move on while the panel stays open
void load()
