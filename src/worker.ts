/// <reference types="node" />
// Lists PRs awaiting your review with gh, and opens each in a new worktree with an agent.
// While enabled it also polls, and with autoStart on starts sessions for new PRs it finds on any fetch.
import { execFile } from 'node:child_process'
import { basename } from 'node:path'
import { promisify } from 'node:util'
import type { OrcaWorkerApi } from 'orca/worker'
import { ticketOf, type AgentStatus, type MyPr, type PrList, type ReviewPr } from './protocol'
import { samplePrList } from './sample'

const run = promisify(execFile)
// Orca started from the Dock has a minimal PATH; gh and git live in Homebrew.
const env = {
  ...process.env,
  PATH: `/opt/homebrew/bin:/usr/local/bin:/Applications/Orca.app/Contents/Resources/bin:${process.env.PATH ?? ''}`
}

export function fillPrompt(template: string, pr: ReviewPr, branch: string): string {
  const values: Record<string, string> = {
    url: pr.url, number: String(pr.number), title: pr.title, repo: pr.repo, author: pr.author, branch
  }
  return template.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all)
}

/** Host and owner/repo (lowercased) of a Git remote URL, either URL-style or scp-style (git@host:owner/repo); else null. */
export function remoteOf(url: string): { host: string; repo: string; ssh: boolean } | null {
  const u = url.trim()
  let host: string, path: string, ssh: boolean
  if (u.includes('://')) {
    try {
      const parsed = new URL(u)
      host = parsed.hostname; path = parsed.pathname; ssh = parsed.protocol === 'ssh:'
    } catch { return null }
  } else {
    const m = u.match(/^(?:[^@/]+@)?([^:/]+):(.+)$/)
    if (!m) return null
    host = m[1]; path = m[2]; ssh = true
  }
  const repo = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
  return /^[^/]+\/[^/]+$/.test(repo) ? { host: host.toLowerCase(), repo: repo.toLowerCase(), ssh } : null
}

const isGitHub = (host: string) => host === 'github.com' || host === 'ssh.github.com'

/** owner/repo of a GitHub remote URL, or null; SSH host aliases in ~/.ssh/config are resolved with ssh -G. */
async function repoOf(url: string): Promise<string | null> {
  const remote = remoteOf(url)
  if (!remote) return null
  if (isGitHub(remote.host)) return remote.repo
  if (!remote.ssh) return null
  const { stdout } = await run('ssh', ['-G', remote.host], { env })
  const host = stdout.match(/^hostname (.+)$/m)?.[1].trim().toLowerCase()
  return host && isGitHub(host) ? remote.repo : null
}

const STARTED = 'started' // repo#number of PRs this plugin already started; never restarted
const TRACKED = 'tracked' // repo#number -> workspace id of review worktrees, removed once merged
const MERGE_TOLD = 'mergeTold' // repo#number of merged PRs whose sessions were told the worktree stayed
const FRESH = 'fresh' // workspace id -> creation time of review worktrees whose first tabs are still to close
const MAX_AUTO_STARTS = 5
const SETUP_QUIET_MS = 2 * 60_000 // setup leaves its shell open, so quiet output is the only sign it finished
const FRESH_MS = 30 * 60_000
const keyOf = (pr: ReviewPr) => `${pr.repo}#${pr.number}`

const SEARCH = `query($q: String!) { search(query: $q, type: ISSUE, first: 100) { nodes { ... on PullRequest {
  number title url updatedAt author { login } repository { nameWithOwner }
  baseRef { associatedPullRequests(states: OPEN, first: 5) { nodes { number isDraft } } }
} } } }`

/** A search result as a ReviewPr; `parent` is the open PR its base branch is the head of, unless that is a Draft. */
// shortcut: Draft parents are taken for feature-branch PRs; a Draft stacked parent goes unseen.
export function prOf(node: any): ReviewPr {
  const parent = (node.baseRef?.associatedPullRequests?.nodes ?? []).find((p: any) => !p.isDraft)?.number
  return {
    repo: node.repository.nameWithOwner, number: node.number, title: node.title, url: node.url,
    author: node.author?.login ?? '', updatedAt: node.updatedAt, ...(parent ? { parent } : {})
  }
}

async function searchPrs(filter: string): Promise<ReviewPr[]> {
  const { stdout } = await run('gh', [
    'api', 'graphql', '-f', `query=${SEARCH}`, '-f', `q=is:pr is:open draft:false -author:@me ${filter}`
  ], { env })
  return (JSON.parse(stdout).data.search.nodes as any[]).filter((n) => n.number).map(prOf)
}

// shortcut: counts the first 100 review threads only; a PR with more shows too few comments.
const MINE = `query($q: String!) { search(query: $q, type: ISSUE, first: 50) { nodes { ... on PullRequest {
  number title url updatedAt isDraft reviewDecision mergeable author { login } repository { nameWithOwner }
  comments { totalCount } reviewThreads(first: 100) { nodes { comments { totalCount } } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
} } } }`

/** A search result of your own PRs as a MyPr. */
export function myPrOf(node: any): MyPr {
  return {
    ...prOf(node), draft: node.isDraft === true, decision: node.reviewDecision ?? null,
    comments: (node.comments?.totalCount ?? 0) + (node.reviewThreads?.nodes ?? []).reduce((n: number, t: any) => n + (t.comments?.totalCount ?? 0), 0),
    ci: node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null,
    conflict: node.mergeable === 'CONFLICTING'
  }
}

async function listMine(): Promise<MyPr[]> {
  const { stdout } = await run('gh', ['api', 'graphql', '-f', `query=${MINE}`, '-f', 'q=is:pr is:open author:@me'], { env })
  return (JSON.parse(stdout).data.search.nodes as any[]).filter((n) => n.number).map(myPrOf)
}

/** Requested PRs, then reviewed ones not already requested marked `reviewed`, newest first. */
export function mergePrs(requested: ReviewPr[], reviewed: ReviewPr[]): ReviewPr[] {
  const keys = new Set(requested.map(keyOf))
  return [...requested, ...reviewed.filter((pr) => !keys.has(keyOf(pr))).map((pr) => ({ ...pr, reviewed: true }))]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** Open PRs requesting your review, and those you reviewed, marked `approved` when your latest verdict approves. */
async function listPrs(login: string): Promise<ReviewPr[]> {
  const [requested, reviewed] = await Promise.all([searchPrs('review-requested:@me'), searchPrs('reviewed-by:@me')])
  const keys = new Set(requested.map(keyOf))
  const approved = await Promise.all(reviewed.map(async (pr) => {
    if (keys.has(keyOf(pr))) return false
    const { stdout } = await run('gh', ['pr', 'view', String(pr.number), '-R', pr.repo, '--json', 'reviews'], { env })
    return approvedBy(JSON.parse(stdout).reviews ?? [], login)
  }))
  return mergePrs(requested, reviewed.map((pr, i) => (approved[i] ? { ...pr, approved: true } : pr)))
}

/** <repo>_<ticket ID> when the title starts with one, as in "[ABC-2618] …" or "ABC-2806 …"; else <repo>_<number>. */
export function workspaceNameOf(pr: ReviewPr): string {
  return `${pr.repo.split('/').pop()}_${ticketOf(pr.title) ?? pr.number}`
}

/** PRs to auto-start: not started before and not skipped, newest first, at most `max`. */
export function pickNew(prs: ReviewPr[], skip: Set<string>, max = MAX_AUTO_STARTS): ReviewPr[] {
  return prs.filter((pr) => !skip.has(keyOf(pr))).slice(0, max)
}

type Review = { author?: { login?: string } | null; state: string; submittedAt?: string }

/** Whether `login`'s latest review that sets a verdict is an approval; later comments keep it. */
export function approvedBy(reviews: Review[], login: string): boolean {
  const verdicts = reviews
    .filter((r) => r.author?.login === login && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state))
    .sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''))
  return verdicts.at(-1)?.state === 'APPROVED'
}

type Terminal = { handle: string; title?: string; lastOutputAt?: number; worktreePath?: string }

/** Handles of the tabs Orca opens with a new worktree: its first shell now, and setup once quiet for a while. */
// shortcut: matched by Orca's default titles; a terminal you open and title the same in that first half hour closes too.
// Older Orca titles the first shell 'Terminal 1'; newer Orca titles it with the worktree's folder name.
export function firstTabsToClose(terminals: Terminal[], now: number): string[] {
  return terminals.filter((t) => t.title === 'Terminal 1' || (t.worktreePath && t.title === basename(t.worktreePath)) ||
    (t.title === 'セットアップ' && now - (t.lastOutputAt ?? now) >= SETUP_QUIET_MS)).map((t) => t.handle)
}

type Workspace = { id: string; path: string; status?: AgentStatus }

/** repo#number -> agent status of its tracked workspace; workspaces gone or without status are left out. */
export function agentStatesOf(ids: Record<string, string>, workspaces: Workspace[]): Record<string, AgentStatus> {
  const byId = new Map(workspaces.map((w) => [w.id, w.status && { state: w.status.state, unread: w.status.unread }]))
  return Object.fromEntries(Object.entries(ids).flatMap(([key, id]) => {
    const status = byId.get(id)
    return status ? [[key, status]] : []
  }))
}

/** The worktreeId (`folder:<id>`) of the named bot's home among `orca worktree ps` rows, or undefined. */
/** The name of the bot whose id or name is `key`; `orca bot list` prints both with a `bot:` prefix, so one is ignored. */
export const botNameOf = (bots: { id: string; name: string }[], key: string) => {
  const k = key.replace(/^bot:/, '')
  return bots.find((b) => b.id === k || b.name === k)?.name
}

export const botHomeOf = (rows: { worktreeId: string; bot?: string; botHome?: boolean }[], bot: string) =>
  rows.find((r) => r.botHome && r.bot === bot)?.worktreeId

/** repo#number -> the non-empty comment on its tracked workspace, matched to `orca worktree list` rows by path. */
export function commentsOf(ids: Record<string, string>, workspaces: Workspace[], worktrees: { path: string; comment?: string }[]): Record<string, string> {
  const pathOf = new Map(workspaces.map((w) => [w.id, w.path]))
  const byPath = new Map(worktrees.map((w) => [w.path, w.comment?.trim()]))
  return Object.fromEntries(Object.entries(ids).flatMap(([key, id]) => {
    const comment = byPath.get(pathOf.get(id) ?? '')
    return comment ? [[key, comment]] : []
  }))
}

/** `fn`, but a call made while one is running joins that run instead of starting another. */
export function joined(fn: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined
  return () => (running ??= fn().finally(() => { running = undefined }))
}

let timer: ReturnType<typeof setTimeout> | undefined
let stopped = false // set by deactivate, so a poll still running then schedules no next one

export default function activate(orca: OrcaWorkerApi): void {
  stopped = false
  const inFlight = new Set<string>()
  const failed = new Set<string>() // auto-start failures, retried after the worker restarts

  async function started(): Promise<string[]> {
    const value = await orca.storage.get(STARTED)
    return Array.isArray(value) ? (value as string[]) : []
  }

  async function tracked(): Promise<Record<string, string>> {
    const value = await orca.storage.get(TRACKED)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, string>) : {}
  }

  async function mergeTold(): Promise<string[]> {
    const value = await orca.storage.get(MERGE_TOLD)
    return Array.isArray(value) ? (value as string[]) : []
  }

  /** Mails each agent session in the worktree, so it tells you in its chat that the PR merged but the worktree stayed. */
  async function tellMergedKept(key: string, path: string, error: string): Promise<void> {
    const { stdout } = await run('orca', ['agent', 'list', '--worktree', `path:${path}`, '--json'], { env })
    const ids = (JSON.parse(stdout).result?.agents ?? []).map((a: any) => a.orcaSessionId).filter(Boolean)
    const body = `${key} がマージされましたが、worktree（${path}）を自動で消せませんでした。未 commit の変更があるかもしれません。`
      + `このことをユーザーにチャットで伝えてください。worktree を消すかどうかはユーザーが決めます。\n\n消せなかった理由: ${error.slice(0, 500)}`
    for (const id of ids) {
      // The worker has no terminal or session to send from, and a chat cannot be named as --from; send as the chat itself.
      await run('orca', ['orchestration', 'send', '--to', `orca_session_id:${id}`, '--type', 'status',
        '--subject', `${key} がマージされました（worktree は残っています）`, '--body', body, '--json'],
      { env: { ...env, ORCA_AGENT_SESSION_ID: id } })
    }
  }

  async function freshOf(): Promise<Record<string, number>> {
    const value = await orca.storage.get(FRESH)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, number>) : {}
  }

  /** Puts the workspace under the bot's home, so review worktrees don't bury the project list; workspace.create takes no parent, so the CLI sets it after. */
  async function underBot(workspaceId: string, botKey: string): Promise<void> {
    // worktree ps names bots but has no ids, so look the name up first.
    const bots: { id: string; name: string }[] = JSON.parse((await run('orca', ['bot', 'list', '--json'], { env })).stdout).result?.bots ?? []
    // An id survives renaming the bot; a name is easier to type.
    const bot = botNameOf(bots, botKey)
    if (!bot) throw new Error(`bot「${botKey}」が見つかりません`)
    const { stdout } = await run('orca', ['worktree', 'ps', '--json'], { env })
    const home = botHomeOf(JSON.parse(stdout).result?.worktrees ?? [], bot)
    if (!home) throw new Error(`bot「${bot}」のホームが見つかりません`)
    await run('orca', ['worktree', 'set', '--worktree', workspaceId, '--parent-worktree', home, '--json'], { env })
  }

  /** Closes the first tabs of review worktrees this plugin created, until each is half an hour old. */
  async function closeFirstTabs(): Promise<void> {
    const fresh = await freshOf()
    if (!Object.keys(fresh).length) return
    const now = Date.now()
    const keep: Record<string, number> = {}
    for (const [id, createdAt] of Object.entries(fresh)) {
      if (now - createdAt > FRESH_MS) continue
      keep[id] = createdAt
      try {
        const { stdout } = await run('orca', ['terminal', 'list', '--worktree', id, '--json'], { env })
        const terminals: Terminal[] = JSON.parse(stdout).result?.terminals ?? []
        const handles = firstTabsToClose(terminals, now)
        for (const handle of handles) {
          await run('orca', ['terminal', 'close', '--terminal', handle, '--tab', '--json'], { env })
        }
        // Once setup is closed, nothing else opens by itself.
        if (terminals.some((t) => t.title === 'セットアップ' && handles.includes(t.handle))) delete keep[id]
      } catch (e) {
        orca.log(`close first tabs of ${id} failed: ${(e as Error).message}`)
      }
    }
    await orca.storage.set(FRESH, keep)
  }

  let login: string | undefined
  const me = async () => (login ??= (await run('gh', ['api', 'user', '-q', '.login'], { env })).stdout.trim())

  /** Forgets a review worktree that is gone, so neither the poll nor the panel looks for it again. */
  async function forget(key: string): Promise<void> {
    const { [key]: _, ...rest } = await tracked()
    await orca.storage.set(TRACKED, rest)
    await orca.storage.set(MERGE_TOLD, (await mergeTold()).filter((k) => k !== key))
  }

  /** Removes the review worktrees of merged PRs; approving keeps them, for a re-review. Never forces: Git keeps a dirty worktree. */
  async function removeDone(): Promise<void> {
    const entries = Object.entries(await tracked())
    if (!entries.length) return
    const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
    for (const [key, workspaceId] of entries) {
      const workspace = workspaces.find((w) => w.id === workspaceId)
      if (!workspace) { await forget(key); continue } // removed by hand
      // Do not pull the worktree from under an agent that is still busy in it.
      if (workspace.status?.state === 'working' || workspace.status?.state === 'permission') continue
      const [repo, number] = key.split('#')
      try {
        const { stdout } = await run('gh', ['pr', 'view', number, '-R', repo, '--json', 'state'], { env })
        if (JSON.parse(stdout).state !== 'MERGED') continue
        await run('orca', ['worktree', 'rm', '--worktree', `path:${workspace.path}`, '--json'], { env })
        await forget(key)
        await orca.host.call('notifications.show', { title: 'マージされた PR の worktree を消しました', body: `${key} ${workspace.name}` })
      } catch (e) {
        // A dirty worktree lands here every poll; the next poll tries again. Tell its sessions once.
        orca.log(`remove ${key} failed: ${(e as Error).message}`)
        if (!(await mergeTold()).includes(key)) {
          try {
            await tellMergedKept(key, workspace.path, `${(e as Error).message}\n${(e as { stdout?: string }).stdout ?? ''}`.trim())
            await orca.storage.set(MERGE_TOLD, [...(await mergeTold()), key])
          } catch (e2) {
            orca.log(`tell ${key} merged failed: ${(e2 as Error).message}`)
          }
        }
      }
    }
  }

  // The poll and the reload button can overlap; two runs at once would fail the second rm and report the worktree as kept.
  const removeMerged = joined(async () => {
    if (await demo() || (await orca.settings.get('autoRemove')) === false) return // sample PRs are not real
    await removeDone()
  })

  /** Opens the PR's existing review worktree, or creates one and starts the agent. */
  async function startPr(pr: ReviewPr, open: boolean): Promise<{ workspaceId: string; created: boolean }> {
    const { projects } = await orca.host.call('project.list', {})
    // project ids are opaque, so match on each local Git project's origin URL.
    const candidates = projects.filter((p) => p.kind === 'git' && p.hostId === 'local')
    const repos = await Promise.all(candidates.map((p) =>
      run('git', ['-C', p.path, 'remote', 'get-url', 'origin'], { env })
        .then(({ stdout }) => repoOf(stdout)).catch(() => null)
    ))
    const project = candidates.find((_, i) => repos[i] === pr.repo.toLowerCase())
    if (!project) throw new Error(`${pr.repo} が Orca のプロジェクトにありません。先にプロジェクトとして追加してください`)

    const { workspaces } = await orca.host.call('workspace.list', {})
    const inProject = (name: string) => workspaces.find((w) => w.projectId === project.id && w.name === name)
    // The one this plugin made for the PR, or one named review-<number> as before ticket IDs.
    const trackedId = (await tracked())[keyOf(pr)]
    const existing = workspaces.find((w) => w.id === trackedId) ?? inProject(`review-${pr.number}`)
    if (existing) {
      if (open) await orca.host.call('workspace.open', { workspaceId: existing.id })
      return { workspaceId: existing.id, created: false }
    }

    let name = workspaceNameOf(pr)
    if (inProject(name)) name = `${name}-${pr.number}` // another PR of the same ticket has it

    // refs/pull/N/head works for fork PRs too, unlike the head branch name.
    const base = `origin/pr/${pr.number}`
    await run('git', ['-C', project.path, 'fetch', 'origin', `+refs/pull/${pr.number}/head:refs/remotes/${base}`], { env })

    const settings = await orca.settings.get()
    const template = typeof settings.prompt === 'string' ? settings.prompt : ''
    const prompt = fillPrompt(template, pr, base).trim()
    const { workspaceId } = await orca.host.call('workspace.create', {
      projectId: project.id,
      hostId: project.hostId ?? undefined,
      name,
      baseBranch: base,
      open
    })
    await orca.storage.set(FRESH, { ...(await freshOf()), [workspaceId]: Date.now() })
    const botKey = typeof settings.bot === 'string' ? settings.bot.trim() : ''
    if (botKey) await underBot(workspaceId, botKey).catch((e) => orca.log(`move ${workspaceId} under bot ${botKey} failed: ${(e as Error).message}`))
    // workspace.create's agent always opens a terminal; the CLI can start it as a chat.
    try {
      await run('orca', [
        'agent', 'launch', '--agent', 'claude', '--worktree', workspaceId, '--surface', 'chat',
        ...(prompt ? ['--prompt', prompt] : []), ...(open ? ['--focus'] : []), '--json'
      ], { env })
    } catch (e) {
      throw new Error(`ワークスペース ${workspaceId} は作りましたが、エージェントを起動できませんでした: ${(e as Error).message}`)
    }
    await closeFirstTabs().catch((e) => orca.log(`close first tabs failed: ${(e as Error).message}`))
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
      await orca.storage.set(TRACKED, { ...(await tracked()), [key]: result.workspaceId })
      return result
    } finally {
      inFlight.delete(key)
    }
  }

  let latest: PrList | undefined // the last fetch, so opening a panel needs no gh call

  /** Agent status and comment of each tracked review worktree; workspace.list has no comment, so the CLI gives it. */
  async function agentStates(): Promise<Pick<PrList, 'agents' | 'comments'>> {
    const ids = await tracked()
    if (Object.keys(ids).length === 0) return {}
    const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
    const worktrees = await run('orca', ['worktree', 'list', '--json'], { env })
      .then(({ stdout }) => JSON.parse(stdout).result?.worktrees ?? [], (e) => { orca.log(`worktree list failed: ${(e as Error).message}`); return [] })
    return { agents: agentStatesOf(ids, workspaces), comments: commentsOf(ids, workspaces, worktrees) }
  }

  const demo = async () => (await orca.settings.get('demo')) === true

  async function fetchPrs(): Promise<PrList> {
    if (await demo()) {
      latest = samplePrList(Date.now())
    } else {
      const [prs, mine] = await Promise.all([me().then(listPrs), listMine()])
      latest = { prs, mine, fetchedAt: Date.now(), ...(await agentStates().catch(() => ({}))) }
    }
    const { prs } = latest
    orca.panels.post('prs.changed', latest)
    await orca.host.call('statusBar.update', {
      id: 'review-requests', text: `レビュー依頼 ${prs.length}`, tone: prs.length ? 'warning' : 'neutral'
    })
    // Every fetch, not only the poll, so a PR the panel shows is never left for the next poll. Not awaited: starting takes minutes.
    autoStart(prs).catch((e) => orca.log(`auto-start failed: ${(e as Error).message}`))
    return latest
  }

  let autoStarting = false // a fetch during a run leaves the PRs it finds to the next fetch, so none starts twice
  async function autoStart(prs: ReviewPr[]): Promise<void> {
    if (autoStarting || await demo() || (await orca.settings.get('autoStart')) !== true) return
    autoStarting = true
    try {
      const skip = new Set([...(await started()), ...failed, ...inFlight])
      // Auto-start answers review requests only, not PRs you already reviewed.
      for (const pr of pickNew(prs.filter((pr) => !pr.reviewed), skip)) {
        try {
          const { created } = await startOnce(pr, false)
          if (created) await orca.host.call('notifications.show', { title: 'レビューのセッションを起動しました', body: `${keyOf(pr)} ${pr.title}` })
        } catch (e) {
          failed.add(keyOf(pr))
          orca.log(`auto-start ${keyOf(pr)} failed: ${(e as Error).message}`)
          await orca.host.call('notifications.show', { title: `${keyOf(pr)} のセッションを起動できませんでした`, body: (e as Error).message.slice(0, 200) })
        }
      }
    } finally {
      autoStarting = false
    }
  }

  async function poll(): Promise<void> {
    await fetchPrs()
    if (await demo()) return // sample PRs are not real: never start or remove anything for them
    await closeFirstTabs()
    await removeMerged()
  }

  async function loop(): Promise<void> {
    try {
      await poll()
    } catch (e) {
      orca.log(`poll failed: ${(e as Error).message}`)
    }
    const minutes = Number(await orca.settings.get('intervalMinutes').catch(() => 5)) || 5
    if (!stopped) timer = setTimeout(loop, Math.max(1, minutes) * 60_000)
  }

  orca.settings.onDidChange(() => {
    fetchPrs().catch((e) => orca.log(`fetch after a settings change failed: ${(e as Error).message}`))
  })
  // An agent finishing marks its workspace unread; opening the workspace (workspace.changed) reads it.
  async function postAgentStates(): Promise<void> {
    if (!latest || await demo()) return
    latest = { ...latest, agents: {}, comments: {}, ...(await agentStates()) }
    orca.panels.post('prs.changed', latest)
  }
  orca.events.on('agent.status.changed', postAgentStates)
  orca.events.on('workspace.changed', postAgentStates)
  orca.panels.handle('prs.list', async ({ refresh }) => {
    if (!refresh) return latest || fetchPrs()
    const list = await fetchPrs()
    // The reload button also removes merged PRs' worktrees. Not awaited: the list must not wait for git.
    removeMerged().catch((e) => orca.log(`remove after a reload failed: ${(e as Error).message}`))
    return list
  })
  orca.panels.handle('prs.start', async (pr) => ({ workspaceId: (await startOnce(pr, true)).workspaceId }))
  orca.panels.handle('prs.browse', async (pr) => {
    const { workspaceId } = await startOnce(pr, true)
    await run('orca', ['tab', 'create', '--worktree', workspaceId, '--url', pr.url, '--json'], { env })
    return { workspaceId }
  })
  // By hand, with the same care as removeDone: no --force, and not under a busy agent.
  orca.panels.handle('prs.remove', async (pr) => {
    const key = keyOf(pr)
    if (inFlight.has(key)) throw new Error(`${key} のセッションを作成中です`)
    const workspaceId = (await tracked())[key]
    const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
    const workspace = workspaces.find((w) => w.id === workspaceId)
    if (!workspace) throw new Error('このプラグインが作ったワークツリーはありません')
    if (workspace.status?.state === 'working' || workspace.status?.state === 'permission') {
      throw new Error('エージェントが作業中なので消しません')
    }
    try {
      await run('orca', ['worktree', 'rm', '--worktree', `path:${workspace.path}`, '--json'], { env })
    } catch (e) {
      // orca prints why (e.g. uncommitted changes) as JSON on stdout.
      throw new Error(`${(e as { stdout?: string }).stdout?.trim() || (e as Error).message}`)
    }
    await forget(key)
    await postAgentStates()
    return { workspaceId: workspace.id }
  })
  void loop()
}

export function deactivate(): void {
  stopped = true
  clearTimeout(timer)
}
