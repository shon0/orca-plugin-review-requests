import { assert, test } from 'orca/testing'
import { fillPrompt, pickNew, repoOf } from './worker'

test('fills known placeholders and leaves unknown ones', () => {
  const pr = { repo: 'a/b', number: 7, title: 'T', url: 'https://x/7', author: 'me', isDraft: false, updatedAt: '' }
  assert.equal(fillPrompt('{url} {repo}#{number} {branch} {nope}', pr, 'origin/pr/7'), 'https://x/7 a/b#7 origin/pr/7 {nope}')
})

test('reads owner/repo from GitHub remote URLs', () => {
  assert.equal(repoOf('https://github.com/shon0/lab.git\n'), 'shon0/lab')
  assert.equal(repoOf('git@github.com:Sumashin/smaluna-meta.git'), 'sumashin/smaluna-meta')
  assert.equal(repoOf('https://github.com/a/b'), 'a/b')
  assert.equal(repoOf('https://gitlab.com/a/b.git'), null)
})

test('picks PRs not started or failed before, at most five', () => {
  const pr = (n: number) => ({ repo: 'a/b', number: n, title: '', url: '', author: '', isDraft: false, updatedAt: '' })
  const prs = [1, 2, 3, 4, 5, 6, 7].map(pr)
  assert.deepEqual(pickNew(prs, new Set(['a/b#1', 'a/b#3'])).map((p) => p.number), [2, 4, 5, 6, 7])
  assert.deepEqual(pickNew(prs, new Set()).length, 5)
})
