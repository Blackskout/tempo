// The server provides a separate opaque scope per account. Never key by a name or login.
const draftStore = (() => {
  let connection
  function database() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open('tempo-drafts', 1)
        request.onupgradeneeded = () => {
          request.result.createObjectStore('forms', {keyPath: ['scope', 'day', 'id']})
        }
        request.onsuccess = () => {
          const db = request.result
          db.onversionchange = () => { db.close(); connection = null }
          resolve(db)
        }
        request.onerror = () => reject(request.error)
        request.onblocked = () => reject(Error('База черновиков занята'))
      }).catch(error => { connection = null; throw error })
    }
    return connection
  }

  async function transaction(mode, action) {
    const db = await database()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('forms', mode)
      const request = action(tx.objectStore('forms'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  }

  // At most one day of drafts is kept in memory. All edits update the view
  // immediately, but the UI only reports persistence after transaction commit.
  async function load(scope, day, changed) {
    const entries = new Map(), pending = new Set(), failed = new Set()
    let unavailable = false
    try {
      if (!scope) throw Error('Нет ключа аккаунта')
      const range = IDBKeyRange.bound([scope, day, 0], [scope, day, Number.MAX_SAFE_INTEGER])
      const rows = await transaction('readonly', store => store.getAll(range))
      for (const row of rows) entries.set(row.id, row)
    } catch { unavailable = true }

    function write(id, fields, guarded = false) {
      const previous = entries.get(id)
      const entry = fields && {...fields, id, scope, day,
        edit: crypto.getRandomValues(new Uint32Array(4)).join('-')}
      if (entry) entries.set(id, entry)
      else entries.delete(id)
      const job = (async () => {
        try {
          if (!scope) throw Error('Нет ключа аккаунта')
          // A submit, discard or tick from an older tab must not erase a later
          // edit. Compare and mutate in one IndexedDB read/write transaction.
          let stale = false
          const current = await transaction('readwrite', store => {
            if (entry && !guarded) return store.put(entry)
            const key = [scope, day, id]
            const request = store.get(key)
            request.onsuccess = () => {
              const saved = request.result
              if (saved?.edit !== previous?.edit || !!saved !== !!previous) {
                stale = true
                return
              }
              if (entry) store.put(entry)
              else store.delete(key)
            }
            return request
          })
          if (stale && entries.get(id) === (entry || undefined)) {
            if (current) entries.set(id, current)
            else entries.delete(id)
          }
          failed.delete(id)
          unavailable = false
          return stale
        } catch { failed.add(id) }
      })()
      pending.add(job)
      changed()
      job.then(() => { pending.delete(job); changed() })
      return job
    }

    return {
      scope, day, write,
      read: id => entries.get(id),
      get pending() { return pending.size > 0 },
      get unsafe() { return failed.size > 0 },
      get unavailable() { return unavailable || failed.size > 0 },
      settle: () => Promise.all(pending)
    }
  }

  return {load}
})()
