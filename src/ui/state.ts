// What a click does: it changes the state in place and names the one side effect for main.ts to run.
// Pure, so the tests check the panel's rules without a frame.
import type { PrList, ReviewPr } from '../protocol.ts'
import { keyOf } from '../rows.ts'

export type UiState = {
  list: PrList | null
  error: { title: string; detail: string; retry?: boolean } | null
  /** repo#number of the PR the worker is busy with (start, browse or remove) */
  starting: string | null
  /** repo#number of the PR whose menu is open */
  menu: string | null
  /** The open menu asks once more before it removes the worktree. */
  confirm: boolean
}

export type Method = 'prs.start' | 'prs.browse' | 'prs.remove'
export type Effect = { kind: 'load' } | { kind: 'request'; method: Method; pr: ReviewPr } | { kind: 'external'; url: string }

export const initialState = (): UiState => ({ list: null, error: null, starting: null, menu: null, confirm: false })

export function closeMenu(s: UiState): void {
  s.menu = null
  s.confirm = false
}

/** `act` and `key` come from the clicked `[data-act]`; `inMenu`: the click was in the open menu or on its button. */
export function onAct(s: UiState, act: string | undefined, key: string | undefined, inMenu: boolean): Effect | null {
  // With a menu open, a click elsewhere only closes it.
  if (s.menu && !inMenu) { closeMenu(s); return null }
  const pr = [...(s.list?.prs ?? []), ...(s.list?.mine ?? [])].find((p) => keyOf(p) === key)
  if (act === 'refresh') return { kind: 'load' }
  if (!pr) return null
  const request = (method: Method): Effect | null => {
    closeMenu(s)
    return s.starting ? null : { kind: 'request', method, pr }
  }
  switch (act) {
    case 'start': return request('prs.start')
    case 'browse': return request('prs.browse')
    case 'remove':
      if (!s.confirm) { s.confirm = true; return null }
      return request('prs.remove')
    case 'menu':
      s.menu = s.menu === keyOf(pr) ? null : keyOf(pr)
      s.confirm = false
      return null
    case 'browser':
    case 'link':
      closeMenu(s)
      return { kind: 'external', url: pr.url }
  }
  return null
}
