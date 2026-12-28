/* ===========================
   Remembers a public list (prices, articles) for a short time, so a busy
   day doesn't ask the database the same thing for every visitor.
   - Visitors asking at the same moment share one query.
   - Once it's out of date, the last answer is used while a fresh one
     loads, unless it's more than STALE_FACTOR times too old.
   - If the database is down, the last answer is still served.
   Call .clear() after saving, so edits show straight away.
   CACHE_MS=0 turns it off (used by the tests).
=========================== */
const STALE_FACTOR = 5;

function memo(load, defaultTtl = 60000) {
  const ttl = process.env.CACHE_MS === undefined ? defaultTtl : Number(process.env.CACHE_MS) || 0;
  let value;
  let loadedAt = null;
  let pending = null;
  let version = 0;

  const refresh = () => {
    if (pending) return pending;
    const startedAt = version;
    const current = load()
      .then((fresh) => {
        // Saved while we were loading: this answer is already old.
        if (startedAt === version) {
          value = fresh;
          loadedAt = Date.now();
        }
        return fresh;
      })
      .finally(() => {
        if (pending === current) pending = null;
      });
    pending = current;
    return current;
  };

  const get = async () => {
    if (!ttl) return load();
    const age = loadedAt === null ? Infinity : Date.now() - loadedAt;
    if (age < ttl) return value;
    if (age < ttl * STALE_FACTOR) {
      refresh().catch((err) => console.error("Refreshing a cached list failed:", err.message));
      return value;
    }
    try {
      return await refresh();
    } catch (err) {
      if (loadedAt === null) throw err;
      console.error("Serving the last known list:", err.message);
      return value;
    }
  };

  get.clear = () => {
    version += 1;
    loadedAt = null;
    pending = null;
  };
  return get;
}

module.exports = memo;
