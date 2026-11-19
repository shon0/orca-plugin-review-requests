// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

export type ReviewPr = {
  repo: string // owner/name
  number: number
  title: string
  url: string
  author: string
  updatedAt: string
  /** Listed only because you reviewed it without approving; no review is requested from you now. */
  reviewed?: boolean
}

/** Agent status of a workspace, as `workspace.list` reports it. */
export type AgentState = 'working' | 'permission' | 'done' | 'active' | 'inactive'
/** A workspace's agent status; `unread`: it has news you have not looked at, as Orca's sidebar marks it. */
export type AgentStatus = { state: AgentState; unread: boolean }

/** A fetched list, when it was fetched (ms since the epoch), and the agent status of each PR's review worktree by repo#number. */
export type PrList = { prs: ReviewPr[]; fetchedAt: number; agents?: Record<string, AgentStatus> }

declare module 'orca' {
  interface PluginRequests {
    /** Open PRs awaiting your review: the last poll's list, or a fresh gh fetch with `refresh`. */
    'prs.list': { input: { refresh?: boolean }; output: PrList }
    /** Creates a worktree at the PR head, starts the agent as a chat with the prompt and opens it. */
    'prs.start': { input: ReviewPr; output: { workspaceId: string } }
  }
  interface PluginPanelEvents {
    /** Posted to open panels after every fetch and agent status change. */
    'prs.changed': PrList
  }
}
