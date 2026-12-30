import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

const execFileAsync = promisify(execFile);

// Size queries can be slow on large servers, so results are reused between monitor ticks
const CACHE_TTL_MS = 60_000;
let cache = null;

// Built-in schemas, hidden unless explicitly listed in DB_NAMES
const SYSTEM_DATABASES = new Set([
  'postgres',
  'mysql',
  'information_schema',
  'performance_schema',
  'sys',
  'admin',
  'local',
  'config',
]);

/**
 * Runs a database client without a shell. Passwords go through the environment,
 * never argv, so they do not show up in the process list.
 */
async function runClient(command, args, env = {}, timeout = 5000) {
  const { stdout } = await execFileAsync(command, args, {
    timeout,
    maxBuffer: 1024 * 1024 * 2,
    env: { ...process.env, ...env },
  });
  return stdout;
}

function parseUrl(url) {
  if (!url) return null;
  const parsed = new URL(url);
  return {
    protocol: parsed.protocol,
    host: parsed.hostname,
    port: parsed.port,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
    params: parsed.searchParams,
  };
}

function parseRows(stdout) {
  return stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.split('\t'));
}

const toNumber = (value) => (value === '' || value === undefined ? null : Number(value));

async function queryPostgres(url, run) {
  const u = parseUrl(url);
  const env = { PGCONNECT_TIMEOUT: '3', PGDATABASE: u?.database || 'postgres' };
  if (u?.host) env.PGHOST = u.host;
  if (u?.port) env.PGPORT = u.port;
  if (u?.user) env.PGUSER = u.user;
  if (u?.password) env.PGPASSWORD = u.password;
  if (u?.params.get('sslmode')) env.PGSSLMODE = u.params.get('sslmode');

  const sql = `
    SELECT d.datname,
      CASE WHEN has_database_privilege(d.datname, 'CONNECT') OR pg_has_role('pg_read_all_stats', 'USAGE')
        THEN pg_database_size(d.datname) END,
      (SELECT count(*) FROM pg_stat_activity a WHERE a.datname = d.datname AND a.pid <> pg_backend_pid()),
      current_setting('server_version')
    FROM pg_database d WHERE NOT d.datistemplate`;

  const rows = parseRows(await run('psql', ['-X', '-w', '-A', '-t', '-F', '\t', '-c', sql], env));
  return {
    version: rows[0]?.[3]?.split(' ')[0] || '',
    databases: rows.map(([name, size, connections]) => ({
      name,
      size: toNumber(size),
      connections: toNumber(connections),
    })),
  };
}

async function queryMysql(url, run) {
  const u = parseUrl(url);
  const args = ['--batch', '--skip-column-names', '--connect-timeout=3'];
  if (u?.host) args.push('--protocol=TCP', `--host=${u.host}`);
  if (u?.port) args.push(`--port=${u.port}`);
  if (u?.user) args.push(`--user=${u.user}`);
  const env = u?.password ? { MYSQL_PWD: u.password } : {};

  // MySQL 8 caches table sizes for 24h unless told otherwise; MariaDB skips this versioned comment
  args.push(
    '-e',
    `/*!80003 SET SESSION information_schema_stats_expiry = 0 */;
     SELECT s.schema_name,
       COALESCE(SUM(t.data_length + t.index_length), 0),
       (SELECT COUNT(*) FROM information_schema.processlist p
         WHERE p.db = s.schema_name AND p.id <> CONNECTION_ID()),
       VERSION()
     FROM information_schema.schemata s
     LEFT JOIN information_schema.tables t ON t.table_schema = s.schema_name
     GROUP BY s.schema_name`
  );

  let stdout;
  try {
    stdout = await run('mysql', args, env);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    stdout = await run('mariadb', args, env);
  }

  const rows = parseRows(stdout);
  return {
    version: rows[0]?.[3]?.split('-')[0] || '',
    databases: rows.map(([name, size, connections]) => ({
      name,
      size: toNumber(size),
      connections: toNumber(connections),
    })),
  };
}

async function queryMongo(url, run) {
  const script = `
    const conn = connect(process.env.BOT_MONGO_URL);
    const admin = conn.getSiblingDB('admin');
    let clients = null;
    try { clients = admin.serverStatus().connections.current; } catch (e) {}
    const list = admin.runCommand({ listDatabases: 1 }).databases;
    print(JSON.stringify({
      version: conn.version(),
      clients,
      databases: list.map((d) => ({ name: d.name, size: Number(d.sizeOnDisk) })),
    }));`;

  const stdout = await run(
    'mongosh',
    ['--nodb', '--quiet', '--eval', script],
    { BOT_MONGO_URL: url || 'mongodb://127.0.0.1:27017/admin?serverSelectionTimeoutMS=3000' },
    10000
  );

  const data = JSON.parse(stdout.trim().split(/\r?\n/).pop());
  return {
    version: data.version || '',
    clients: data.clients,
    databases: data.databases.map((d) => ({ ...d, connections: null })),
  };
}

async function queryRedis(url, run) {
  const u = parseUrl(url);
  const args = [];
  if (u?.host) args.push('-h', u.host);
  if (u?.port) args.push('-p', u.port);
  if (u?.user) args.push('--user', u.user);
  if (u?.protocol === 'rediss:') args.push('--tls');
  args.push('INFO');
  const env = u?.password ? { REDISCLI_AUTH: u.password } : {};

  const stdout = await run('redis-cli', args, env);
  const info = Object.fromEntries(
    stdout
      .split(/\r?\n/)
      .filter((line) => line.includes(':') && !line.startsWith('#'))
      .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1)])
  );

  // redis-cli exits 0 on auth errors, so check for real INFO output
  if (!info.redis_version) throw new Error(stdout.trim() || 'No INFO response');

  const keys = Object.entries(info)
    .filter(([key]) => /^db\d+$/.test(key))
    .reduce((sum, [, value]) => sum + Number(value.match(/keys=(\d+)/)?.[1] || 0), 0);

  return {
    version: info.redis_version,
    clients: Math.max(0, Number(info.connected_clients || 1) - 1),
    memory: Number(info.used_memory || 0),
    keys,
    databases: [],
  };
}

const ENGINES = {
  postgres: { label: 'PostgreSQL', query: queryPostgres },
  mysql: { label: 'MySQL', query: queryMysql },
  mongodb: { label: 'MongoDB', query: queryMongo },
  redis: { label: 'Redis', query: queryRedis },
};

const ALIASES = { postgresql: 'postgres', mariadb: 'mysql', mongo: 'mongodb' };

/**
 * Maps a client failure to a short reason. Raw messages are not shown in Discord
 * because they can contain hostnames and usernames.
 */
export function describeDbError(err) {
  const text = `${err?.stderr || ''} ${err?.stdout || ''} ${err?.message || ''}`.toLowerCase();
  if (err?.code === 'ENOENT') return 'client not installed';
  if (err?.killed || text.includes('timed out') || text.includes('timeout expired')) return 'timed out';
  if (/authentication|access denied|noauth|wrongpass|no password supplied/.test(text)) return 'login failed';
  if (/refused|can't connect|could not connect|no such file/.test(text)) return 'not reachable';
  return 'query failed';
}

async function queryEngine(key, url, names, run) {
  const { label, query } = ENGINES[key];
  try {
    const result = await query(url, run);
    const wanted = new Set(names.map((n) => n.toLowerCase()));
    const databases = result.databases
      .filter((db) =>
        wanted.size > 0
          ? wanted.has(db.name.toLowerCase())
          : !SYSTEM_DATABASES.has(db.name.toLowerCase())
      )
      .sort((a, b) => (b.size || 0) - (a.size || 0));
    return { ...result, engine: key, label, online: true, databases };
  } catch (err) {
    const error = describeDbError(err);
    logger.warn(`Database check for ${label} failed (${error}):`, (err.stderr || err.message || '').trim());
    return { engine: key, label, online: false, error, databases: [] };
  }
}

/**
 * Returns status, sizes and connection counts for the configured database engines.
 */
export async function getDatabaseStats({
  engines = config.dbEngines,
  names = config.dbNames,
  urls = config.dbUrls,
  run = runClient,
  useCache = true,
} = {}) {
  const keys = [...new Set(engines.map((e) => ALIASES[e] || e))].filter((e) => ENGINES[e]);
  if (keys.length === 0) {
    return { enabled: false, engines: [] };
  }

  if (useCache && cache && Date.now() - cache.time < CACHE_TTL_MS) {
    return cache.data;
  }

  const results = await Promise.all(keys.map((key) => queryEngine(key, urls[key], names, run)));
  const data = { enabled: true, engines: results };
  if (useCache) cache = { time: Date.now(), data };
  return data;
}
