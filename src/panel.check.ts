// Scenarios for looking at the panel without real PRs:
//   orca plugin check . --json                     renders every scenario
//   orca plugin shot . --scenario <name>           saves a PNG of one (Orca's window hidden or minimized)
import { defineCheck, hostError } from 'orca/testing'
import type { PrList } from './protocol'
import { samplePrList } from './sample'

const now = Date.now()

export default defineCheck({
  list: { requests: { 'prs.list': () => samplePrList(now) } },
  empty: { requests: { 'prs.list': (): PrList => ({ prs: [], fetchedAt: now }) } },
  error: { requests: { 'prs.list': () => { throw hostError('action_failed', 'gh: authentication required') } } }
})
