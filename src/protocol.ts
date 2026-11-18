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

declare module 'orca' {
  interface PluginRequests {
    /** Open PRs where a review is requested from the gh user. */
    'prs.list': { output: ReviewPr[] }
    /** Creates a worktree at the PR head, starts the agent with the prompt and opens it. */
    'prs.start': { input: ReviewPr; output: { workspaceId: string } }
  }
}
