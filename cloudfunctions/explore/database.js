const collections = Object.freeze({
  shops: 'shops', images: 'shop_images', bloggers: 'bloggers', videos: 'videos', links: 'video_shops',
  comments: 'comments', offers: 'group_buy_offers', tasks: 'operation_tasks', logs: 'audit_logs',
  operators: 'operators', settings: 'settings', uploads: 'media_uploads', profiles: 'user_profiles',
  favorites: 'shop_favorites',
})

const indexes = {
  shops: [
    { name: 'city_status_publish', keys: { city: 1, status: 1, publishedAt: -1 } },
    { name: 'status_location', keys: { status: 1, lat: 1, lng: 1 } },
    { name: 'geographic_location', keys: { location: '2dsphere' } },
  ],
  images: [{ name: 'shop_order', keys: { shopId: 1, position: 1 } }],
  videos: [{ name: 'blogger_status', keys: { bloggerId: 1, status: 1, updatedAt: -1 } }],
  links: [{ name: 'shop_id', keys: { shopId: 1 } }, { name: 'video_shop_unique', keys: { videoId: 1, shopId: 1 }, unique: true }],
  comments: [
    { name: 'shop_status_created', keys: { shopId: 1, status: 1, createdAt: -1 } },
    { name: 'status_created', keys: { status: 1, createdAt: -1 } },
    { name: 'actor_created', keys: { actor: 1, createdAt: -1 } },
  ],
  offers: [{ name: 'shop_status', keys: { shopId: 1, status: 1 } }],
  favorites: [{ name: 'actor_created', keys: { actor: 1, createdAt: -1, _id: 1 } }],
  tasks: [
    { name: 'status_created', keys: { status: 1, createdAt: -1 } },
    { name: 'actor_created', keys: { actor: 1, createdAt: -1 } },
    { name: 'actor_kind_created', keys: { actor: 1, kind: 1, createdAt: -1 } },
  ],
}

function missingDocument(error) {
  const message = String(error.errMsg || error.message)
  return /cannot find document|document (?:with _id \S+ )?(?:not exist|does not exist)/i.test(message) ||
    error.code === 'DATABASE_DOCUMENT_NOT_EXIST'
}

function fromDocument({ _id, _openid, ...row }) {
  return { ...row, id: _id }
}

function createDatabase(db, handle = db) {
  function table(key) { return handle.collection(collections[key]) }
  function condition({ match, ids, range, like } = {}) {
    const result = { ...match }
    for (const [key, values] of Object.entries(ids || {})) result[key] = db.command.in(values)
    for (const [key, [low, high]] of Object.entries(range || {})) result[key] = db.command.gte(low).and(db.command.lte(high))
    for (const [key, value] of Object.entries(like || {})) result[key] = db.RegExp({ regexp: value.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&'), options: 'i' })
    return result
  }

  return {
    async get(key, id) {
      if (!id) return null
      try {
        const { data } = await table(key).doc(id).get()
        return data ? fromDocument(data) : null
      } catch (error) {
        if (missingDocument(error)) return null
        throw error
      }
    },
    async list(key, filter = {}, { limit = 40, offset = 0, sort = [['updatedAt', 'desc']], fields } = {}) {
      let query = table(key).where(condition(filter))
      for (const [field, direction] of sort) query = query.orderBy(field, direction)
      if (fields) query = query.field({ _id: true, ...Object.fromEntries(fields.map((field) => [field, true])) })
      const { data } = await query.skip(offset).limit(limit).get()
      return data.map(fromDocument)
    },
    async total(key, filter) { return (await table(key).where(condition(filter)).count()).total },
    async put(key, row) {
      const { id, ...values } = row
      await table(key).doc(id).set({ data: Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) })
      return row
    },
    async remove(key, id) { await table(key).doc(id).remove() },
    point(lng, lat) { return db.Geo.Point(lng, lat) },
    transaction(work) { return db.runTransaction((transaction) => work(createDatabase(db, transaction))) },
  }
}

module.exports = { createDatabase, collections, indexes }
