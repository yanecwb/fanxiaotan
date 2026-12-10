import type { AdminChoice, PageResult } from '../../../../shared/domain'
import { api } from '../../../lib/api'
import { sectionRevision } from '../../../lib/content-revisions'

type ChoiceType = 'shops' | 'bloggers'
const cache = new Map<ChoiceType, { revision: number; expiresAt: number; request: Promise<AdminChoice[]> }>()

async function fetchChoices(type: ChoiceType) {
  const choices: AdminChoice[] = []
  let cursor: number | null = 0
  while (cursor !== null) {
    const page: PageResult<AdminChoice> = await api('adminOptions', { type, cursor })
    choices.push(...page.rows)
    if (page.next === cursor) throw new Error('候选列表分页暂不可用')
    cursor = page.next
  }
  return choices
}

export function loadOperationsChoices(type: ChoiceType) {
  const revision = sectionRevision(type)
  const now = Date.now()
  const cached = cache.get(type)
  if (cached && cached.revision === revision && cached.expiresAt > now) return cached.request
  const request = fetchChoices(type).catch((failure: unknown) => {
    if (cache.get(type)?.request === request) cache.delete(type)
    throw failure
  })
  cache.set(type, { revision, expiresAt: now + 10 * 60 * 1000, request })
  return request
}
