import { onScopeDispose, ref, shallowRef } from 'vue'
import type { PageResult } from '../../shared/domain'
import { errorMessage } from './api'

type RecordId = { id: string }

export function mergePageRows<Row extends RecordId>(previous: Row[], incoming: Row[]) {
  const rows = new Map(previous.map((row) => [row.id, row]))
  for (const row of incoming) rows.set(row.id, row)
  return [...rows.values()]
}

export function usePagedRecords<Row extends RecordId>(read: (cursor: number) => Promise<PageResult<Row>>, options: {
  revision: () => number
  blocked?: () => boolean
  reconcile?: (row: Row, previous?: Row) => Row
}) {
  const rows = shallowRef<Row[]>([])
  const next = ref<number | null>(null)
  const loaded = ref(false)
  const loading = ref(false)
  const refreshing = ref(false)
  const error = ref('')
  const moreError = ref(false)
  let loadedRevision = -1
  let pending: Promise<void> | undefined
  let disposed = false

  function load(more = false): Promise<void> | undefined {
    if (pending) return pending
    if (disposed || options.blocked?.() || (more && next.value === null)) return
    const revision = options.revision()
    const append = more && revision === loadedRevision
    const cursor = append ? next.value ?? 0 : 0
    loading.value = true
    refreshing.value = loaded.value && !append
    error.value = ''
    moreError.value = false
    const request = Promise.resolve().then(() => read(cursor)).then((page) => {
      if (disposed) return
      if (revision !== options.revision()) {
        pending = undefined
        return load()
      }
      const reconcile = options.reconcile
      const previous = reconcile ? new Map(rows.value.map((row) => [row.id, row])) : undefined
      const incoming = reconcile ? page.rows.map((row) => reconcile(row, previous?.get(row.id))) : page.rows
      rows.value = append ? mergePageRows(rows.value, incoming) : incoming
      next.value = page.next
      loaded.value = true
      loadedRevision = revision
    }).catch((failure: unknown) => {
      if (disposed) return
      if (append) moreError.value = true
      else error.value = errorMessage(failure)
    }).finally(() => {
      if (pending !== request) return
      pending = undefined
      loading.value = false
      refreshing.value = false
    })
    pending = request
    return request
  }

  function refreshIfChanged() { if (loadedRevision !== options.revision()) return load() }

  function removeLocal(id: string, previousRevision: number) {
    const remaining = rows.value.filter((row) => row.id !== id)
    if (remaining.length === rows.value.length) return
    rows.value = remaining
    if (next.value !== null) next.value = Math.max(0, next.value - 1)
    if (loadedRevision === previousRevision) loadedRevision = options.revision()
  }

  onScopeDispose(() => { disposed = true })
  return { rows, next, loaded, loading, refreshing, error, moreError, load, refreshIfChanged, removeLocal }
}
