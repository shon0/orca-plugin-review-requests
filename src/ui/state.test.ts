// What a click does, without a frame: the state it leaves and the effect it asks for.
import { assert, test } from 'orca/testing'
import { samplePrList } from '../sample.ts'
import { initialState, onAct } from './state.ts'

const K = 'acme/web#101'
const loaded = () => ({ ...initialState(), list: samplePrList(0) })
const pr = samplePrList(0).prs[0]

test('a card starts its session, but not while another one is busy', () => {
  const s = loaded()
  assert.deepEqual(onAct(s, 'start', K, false), { kind: 'request', method: 'prs.start', pr })
  s.starting = 'acme/api#103'
  assert.equal(onAct(s, 'start', K, false), null)
})

test('the menu opens and closes, and a click outside only closes it', () => {
  const s = loaded()
  assert.equal(onAct(s, 'menu', K, true), null)
  assert.equal(s.menu, K)
  assert.equal(onAct(s, 'start', 'acme/web#102', false), null) // closes the menu instead of starting
  assert.equal(s.menu, null)
  onAct(s, 'menu', K, true)
  onAct(s, 'menu', K, true)
  assert.equal(s.menu, null)
})

test('the menu opens the PR in the browser or in a worktree tab', () => {
  const s = loaded()
  onAct(s, 'menu', K, true)
  assert.deepEqual(onAct(s, 'browser', K, true), { kind: 'external', url: pr.url })
  assert.equal(s.menu, null)
  onAct(s, 'menu', K, true)
  assert.deepEqual(onAct(s, 'browse', K, true), { kind: 'request', method: 'prs.browse', pr })
  assert.deepEqual(onAct(s, 'link', K, false), { kind: 'external', url: pr.url })
})

test('removing the worktree asks once more, and reopening the menu asks again', () => {
  const s = loaded()
  onAct(s, 'menu', K, true)
  assert.equal(onAct(s, 'remove', K, true), null)
  assert.equal(s.confirm, true)
  onAct(s, 'menu', K, true) // closes
  onAct(s, 'menu', K, true) // opens again
  assert.equal(onAct(s, 'remove', K, true), null)
  assert.deepEqual(onAct(s, 'remove', K, true), { kind: 'request', method: 'prs.remove', pr })
  assert.deepEqual([s.menu, s.confirm], [null, false])
})

test('refresh loads; an unknown PR does nothing', () => {
  const s = initialState()
  assert.deepEqual(onAct(s, 'refresh', undefined, false), { kind: 'load' })
  assert.equal(onAct(s, 'start', K, false), null)
})
