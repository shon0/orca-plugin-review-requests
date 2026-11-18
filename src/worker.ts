// Lists PRs awaiting your review with gh, and opens each in a new worktree with an agent.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { OrcaWorkerApi } from 'orca/worker'
import type { ReviewPr } from './protocol'

const run = promisify(execFile)
// Orca started from the Dock has a minimal PATH; gh and git live in Homebrew.
const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ''}` }

export function fillPrompt(template: string, pr: ReviewPr, branch: string): string {
  const values: Record<string, string> = {
    url: pr.url, number: String(pr.number), title: pr.title, repo: pr.repo, author: pr.author, branch
  }
  return template.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all)
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('prs.list', async () => {
    const { stdout } = await run('gh', [
      'search', 'prs', '--review-requested=@me', '--state=open', '--limit=100',
      '--json', 'number,title,url,repository,author,isDraft,updatedAt'
    ], { env })
    const rows = JSON.parse(stdout) as any[]
    return rows
      .map((r) => ({
        repo: r.repository.nameWithOwner, number: r.number, title: r.title, url: r.url,
        author: r.author?.login ?? '', isDraft: r.isDraft, updatedAt: r.updatedAt
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  })

  orca.panels.handle('prs.start', async (pr) => {
    const { projects } = await orca.host.call('project.list', {})
    const project = projects.find(
      (p) => p.kind === 'git' && p.hostId === 'local' && p.id.toLowerCase() === `github:${pr.repo.toLowerCase()}`
    )
    if (!project) throw new Error(`${pr.repo} が Orca のプロジェクトにありません。先にプロジェクトとして追加してください`)

    // refs/pull/N/head works for fork PRs too, unlike the head branch name.
    const base = `origin/pr/${pr.number}`
    await run('git', ['-C', project.path, 'fetch', 'origin', `+refs/pull/${pr.number}/head:refs/remotes/${base}`], { env })

    const settings = await orca.settings.get()
    const agent = typeof settings.agent === 'string' ? settings.agent : 'claude'
    const template = typeof settings.prompt === 'string' ? settings.prompt : ''
    const prompt = fillPrompt(template, pr, base).trim()
    const { workspaceId } = await orca.host.call('workspace.create', {
      projectId: project.id,
      hostId: project.hostId ?? undefined,
      name: `review-${pr.number}`,
      baseBranch: base,
      agent,
      ...(prompt ? { prompt } : {}),
      open: true
    })
    return { workspaceId }
  })
}
