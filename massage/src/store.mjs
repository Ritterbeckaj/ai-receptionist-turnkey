/**
 * Event store. Uses D1 when bound, otherwise an in-process memory store.
 * The demo intentionally never requires a database.
 */

export function createStore(env = {}) {
  const memory = [];

  return {
    async add(event) {
      const record = {
        id: event.id || `evt-${memory.length + 1}-${event.type || "unknown"}`,
        created_at: event.created_at || new Date().toISOString(),
        ...event,
      };
      memory.push(record);
      if (env.DB) {
        try {
          await env.DB.prepare(
            "INSERT INTO events (id, created_at, type, channel, label, detail, vertical, tier, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
            .bind(
              record.id, record.created_at, record.type || "unknown", record.channel || "system",
              record.label || "", record.detail || "", record.vertical || "", record.tier || "", record.session_id || "",
            )
            .run();
        } catch (error) {
          console.error("D1 event write failed; keeping memory copy", error);
        }
      }
      return record;
    },

    async list(limit = 200) {
      if (env.DB) {
        try {
          const { results } = await env.DB.prepare(
            "SELECT id, created_at, type, channel, label, detail, vertical, tier, session_id FROM events ORDER BY created_at DESC LIMIT ?",
          ).bind(limit).all();
          if (results?.length) return results;
        } catch (error) {
          console.error("D1 event read failed; using memory copy", error);
        }
      }
      return [...memory].reverse().slice(0, limit);
    },

    async clear() {
      memory.length = 0;
      if (env.DB) {
        try {
          await env.DB.prepare("DELETE FROM events").run();
        } catch (error) {
          console.error("D1 event clear failed", error);
        }
      }
    },
  };
}
