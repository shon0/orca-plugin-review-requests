import { assert, test } from 'orca/testing'
import { fillPrompt } from './worker'

test('fills known placeholders and leaves unknown ones', () => {
  const pr = { repo: 'a/b', number: 7, title: 'T', url: 'https://x/7', author: 'me', isDraft: false, updatedAt: '' }
  assert.equal(fillPrompt('{url} {repo}#{number} {branch} {nope}', pr, 'origin/pr/7'), 'https://x/7 a/b#7 origin/pr/7 {nope}')
})
