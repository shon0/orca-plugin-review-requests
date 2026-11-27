// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

/** The ticket ID a PR title starts with, as in "[SMAL-2618] …" or "SMAL-2806 …"; else null. */
// shortcut: a title starting with a look-alike such as "UTF-8 …" yields UTF-8; harmless, only a name.
export function ticketOf(title: string): string | null {
  return title.match(/^\[?([A-Z][A-Z0-9]+-\d+)\]?(?=\s|$)/)?.[1] ?? null
}

export type ReviewPr = {
  repo: string // owner/name
  number: number
  title: string
  url: string
  author: string
  updatedAt: string
  /** Listed only because you reviewed it without approving; no review is requested from you now. */
  reviewed?: boolean
  /** Your latest verdict on it is an approval; listed until it closes, so it does not seem to vanish. */
  approved?: boolean
  /** The open, non-Draft PR whose head is this PR's base: a stack, reviewed after that one. */
  parent?: number
}

/** A PR you opened, with what tells whether it waits on you. */
export type MyPr = ReviewPr & {
  draft: boolean
  /** GitHub's reviewDecision; null when the repository requires no review. */
  decision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null
  /** Comments on the PR: the conversation's and those in review threads, yours and bots' too. */
  comments: number
  /** The combined check state of the last commit; null when it has no checks. */
  ci: 'SUCCESS' | 'FAILURE' | 'ERROR' | 'PENDING' | 'EXPECTED' | null
  conflict: boolean
}

/** Agent status of a workspace, as `workspace.list` reports it. */
export type AgentState = 'working' | 'permission' | 'done' | 'active' | 'inactive'
/** A workspace's agent status; `unread`: it has news you have not looked at, as Orca's sidebar marks it. */
export type AgentStatus = { state: AgentState; unread: boolean }

/** A fetched list, when it was fetched (ms since the epoch), and by repo#number the agent status of each PR's review worktree
 * and the comment its agent left on it (`orca worktree set --comment`). `mine`: your own open PRs, Drafts too. */
export type PrList = { prs: ReviewPr[]; mine?: MyPr[]; fetchedAt: number; agents?: Record<string, AgentStatus>; comments?: Record<string, string> }

declare module 'orca' {
  interface PluginRequests {
    /** Open PRs awaiting your review: the last poll's list, or a fresh gh fetch with `refresh`. */
    'prs.list': { input: { refresh?: boolean }; output: PrList }
    /** Creates a worktree at the PR head, starts the agent as a chat with the prompt and opens it. */
    'prs.start': { input: ReviewPr; output: { workspaceId: string } }
    /** Like prs.start, then opens the PR in a browser tab of that worktree. */
    'prs.browse': { input: ReviewPr; output: { workspaceId: string } }
    /** Removes the PR's review worktree this plugin made; never forced, and not while its agent works. */
    'prs.remove': { input: ReviewPr; output: { workspaceId: string } }
  }
  interface PluginPanelEvents {
    /** Posted to open panels after every fetch and agent status change. */
    'prs.changed': PrList
  }
}
