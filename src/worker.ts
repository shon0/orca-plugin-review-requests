// Lists PRs awaiting your review with gh, and opens each in a new worktree with an agent.
// While enabled it also polls, and with autoStart on starts sessions for new PRs by itself.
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

/** owner/repo (lowercased) of a GitHub remote URL, or null. */
export function repoOf(url: string): string | null {
  const m = url.trim().match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i)
  return m ? m[1].toLowerCase() : null
}

const STARTED = 'started' // repo#number of PRs this plugin already started; never restarted
const MAX_AUTO_STARTS = 5
const keyOf = (pr: ReviewPr) => `${pr.repo}#${pr.number}`

async function listPrs(): Promise<ReviewPr[]> {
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
}

/** PRs to auto-start: not started before and not skipped, newest first, at most `max`. */
export function pickNew(prs: ReviewPr[], skip: Set<string>, max = MAX_AUTO_STARTS): ReviewPr[] {
  return prs.filter((pr) => !skip.has(keyOf(pr))).slice(0, max)
}

let timer: ReturnType<typeof setTimeout> | undefined

export default function activate(orca: OrcaWorkerApi): void {
  const inFlight = new Set<string>()
  const failed = new Set<string>() // auto-start failures, retried after the worker restarts

  async function started(): Promise<string[]> {
    const value = await orca.storage.get(STARTED)
    return Array.isArray(value) ? (value as string[]) : []
  }

  /** Opens the PR's existing review worktree, or creates one and starts the agent. */
  async function startPr(pr: ReviewPr, open: boolean): Promise<{ workspaceId: string; created: boolean }> {
    const { projects } = await orca.host.call('project.list', {})
    // project ids are opaque, so match on each local Git project's origin URL.
    const candidates = projects.filter((p) => p.kind === 'git' && p.hostId === 'local')
    const repos = await Promise.all(candidates.map((p) =>
      run('git', ['-C', p.path, 'remote', 'get-url', 'origin'], { env })
        .then(({ stdout }) => repoOf(stdout), () => null)
    ))
    const project = candidates.find((_, i) => repos[i] === pr.repo.toLowerCase())
    if (!project) throw new Error(`${pr.repo} が Orca のプロジェクトにありません。先にプロジェクトとして追加してください`)

    const name = `review-${pr.number}`
    const { workspaces } = await orca.host.call('workspace.list', {})
    const existing = workspaces.find((w) => w.projectId === project.id && w.name === name)
    if (existing) {
      if (open) await orca.host.call('workspace.open', { workspaceId: existing.id })
      return { workspaceId: existing.id, created: false }
    }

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
      name,
      baseBranch: base,
      agent,
      ...(prompt ? { prompt } : {}),
      open
    })
    return { workspaceId, created: true }
  }

  /** startPr, once at a time per PR, remembering it so polling never starts it again. */
  async function startOnce(pr: ReviewPr, open: boolean) {
    const key = keyOf(pr)
    if (inFlight.has(key)) throw new Error(`${key} のセッションを作成中です`)
    inFlight.add(key)
    try {
      const result = await startPr(pr, open)
      const keys = await started()
      if (!keys.includes(key)) await orca.storage.set(STARTED, [...keys, key])
      return result
    } finally {
      inFlight.delete(key)
    }
  }

  async function poll(): Promise<void> {
    const prs = await listPrs()
    await orca.host.call('statusBar.update', {
      id: 'review-requests', text: `レビュー依頼 ${prs.length}`, tone: prs.length ? 'accent' : 'neutral'
    })
    if ((await orca.settings.get('autoStart')) !== true) return
    const skip = new Set([...(await started()), ...failed, ...inFlight])
    for (const pr of pickNew(prs, skip)) {
      try {
        const { created } = await startOnce(pr, false)
        if (created) await orca.host.call('notifications.show', { title: 'レビューのセッションを起動しました', body: `${keyOf(pr)} ${pr.title}` })
      } catch (e) {
        failed.add(keyOf(pr))
        orca.log(`auto-start ${keyOf(pr)} failed: ${(e as Error).message}`)
        await orca.host.call('notifications.show', { title: `${keyOf(pr)} のセッションを起動できませんでした`, body: (e as Error).message.slice(0, 200) })
      }
    }
  }

  async function loop(): Promise<void> {
    try {
      await poll()
    } catch (e) {
      orca.log(`poll failed: ${(e as Error).message}`)
    }
    const minutes = Number(await orca.settings.get('intervalMinutes').catch(() => 5)) || 5
    timer = setTimeout(loop, Math.max(1, minutes) * 60_000)
  }

  orca.panels.handle('prs.list', () => listPrs())
  orca.panels.handle('prs.start', async (pr) => ({ workspaceId: (await startOnce(pr, true)).workspaceId }))
  void loop()
}

export function deactivate(): void {
  clearTimeout(timer)
}
