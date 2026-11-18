// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

export type ReviewPr = {
  repo: string // owner/name
  number: number
  title: string
  url: string
  author: string
  isDraft: boolean
  updatedAt: string
}

/** A fetched list and when it was fetched (ms since the epoch). */
export type PrList = { prs: ReviewPr[]; fetchedAt: number }

declare module 'orca' {
  interface PluginRequests {
    /** Open PRs awaiting your review: the last poll's list, or a fresh gh fetch with `refresh`. */
    'prs.list': { input: { refresh?: boolean }; output: PrList }
    /** Creates a worktree at the PR head, starts the agent with the prompt and opens it. */
    'prs.start': { input: ReviewPr; output: { workspaceId: string } }
  }
  interface PluginPanelEvents {
    /** Posted to open panels after every fetch. */
    'prs.changed': PrList
  }
}
