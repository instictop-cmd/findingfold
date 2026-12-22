// Adapter exposing the subset of the Node DatabaseSync API the Findingfold
// logic uses, backed by a Durable Object's SQLite storage. Keeping the shape
// means auth.mjs and research.mjs stay shared and unchanged between the local
// Node server and the Cloudflare deployment.
export function openDoDb(storage) {
  const sql = storage.sql;
  return {
    storage,
    prepare(query) {
      let bound = [];
      const run = args => sql.exec(query, ...(args.length ? args : bound));
      const statement = {
        bind(...values) {
          bound = values;
          return statement;
        },
        get: (...values) => run(values).toArray()[0],
        all: (...values) => run(values).toArray(),
        run: (...values) => {
          const cursor = run(values);
          return { changes: cursor.rowsWritten, rowsRead: cursor.rowsRead };
        },
        iterate: (...values) => run(values)[Symbol.iterator](),
      };
      return statement;
    },
    exec(query) { sql.exec(query); },
    // Durable Object SQLite manages transactions through the storage API and
    // rejects SQL BEGIN/COMMIT, so the shared logic uses this hook instead.
    transactionSync: action => storage.transactionSync(action),
  };
}
