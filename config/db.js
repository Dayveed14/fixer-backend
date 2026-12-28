const mysql = require("mysql2");

// TLS to the database is on by default (the hosted MySQL requires it).
// Set DB_SSL=false only for a local or CI database without TLS.
const useSsl = String(process.env.DB_SSL ?? "true").toLowerCase() !== "false";

// How long to wait for a free connection, and for an answer. Without
// these, a database that stops answering leaves every visitor waiting
// for good. (GET_LOCK waits up to 5 seconds, so stay well above that.)
const CONNECT_TIMEOUT_MS = Number(process.env.DB_CONNECT_TIMEOUT_MS) || 10000;
const QUERY_TIMEOUT_MS = Number(process.env.DB_QUERY_TIMEOUT_MS) || 15000;

const pool = mysql
  .createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    port: process.env.DB_PORT,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_SIZE) || 10,
    queueLimit: 0,
    connectTimeout: CONNECT_TIMEOUT_MS,
    ssl: useSsl
      ? {
          minVersion: "TLSv1.2",
          rejectUnauthorized: true,
        }
      : undefined,
  })
  .promise();

function timeoutError(what) {
  return Object.assign(new Error(`The database took too long to ${what}.`), { code: "DB_TIMEOUT", fatal: true });
}

/** `work`, or a DB_TIMEOUT after `ms` (running `onTimeout` first). */
function within(ms, work, what, onTimeout) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => {
      onTimeout?.();
      reject(timeoutError(what));
    }, ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

const poolGetConnection = pool.getConnection.bind(pool);

/** A connection whose every call has a time limit. */
pool.getConnection = async function getConnection() {
  let gaveUp = false;
  const pending = poolGetConnection();
  // One that turns up after we stopped waiting goes straight back.
  pending.then((late) => gaveUp && late.release(), () => {});
  const connection = await within(CONNECT_TIMEOUT_MS, pending, "connect", () => {
    gaveUp = true;
  });

  let closed = false;
  const release = connection.release.bind(connection);
  connection.release = () => {
    if (!closed) release();
  };
  for (const method of ["query", "beginTransaction", "commit", "rollback"]) {
    const original = connection[method].bind(connection);
    connection[method] = (...args) => {
      if (closed) return Promise.reject(timeoutError("answer"));
      return within(QUERY_TIMEOUT_MS, original(...args), "answer", () => {
        // Still busy with the old question, so it can't be reused.
        closed = true;
        connection.destroy();
      });
    };
  }
  return connection;
};

async function runOnce(sql, params) {
  const connection = await pool.getConnection();
  try {
    return await connection.query(sql, params);
  } finally {
    connection.release();
  }
}

pool.query = async function query(sql, params) {
  try {
    return await runOnce(sql, params);
  } catch (err) {
    // The database closed an idle connection (e.g. it restarted): reading
    // again is safe. Writes are never repeated.
    const dropped = ["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE"].includes(err.code);
    if (dropped && /^\s*SELECT\b/i.test(String(sql?.sql ?? sql))) return runOnce(sql, params);
    throw err;
  }
};

module.exports = pool;
