const fs = require('fs');
const path = require('path');

/**
 * 跨环境 SQLite 结构化存储层 (stock_intel 表)
 * 优先使用 Node.js 内置原生 SQLite 引擎 (node:sqlite DatabaseSync -> stock_intel.db)；
 * 支持：1) 删除 .db 后自动重建表；2) 自动补齐新增字段迁移；3) 低版本 Node 自动回退 JSON 幂等存储。
 */

const DATA_DIR = path.resolve(__dirname, '../../data');
const DB_FILE = path.join(DATA_DIR, 'stock_intel.db');
const FALLBACK_JSON_FILE = path.join(DATA_DIR, 'stock_intel_fallback.json');

let nativeSqliteMod = null;
try {
  nativeSqliteMod = require('node:sqlite');
} catch {
  nativeSqliteMod = null;
}

let activeDb = null;
let activeDbPath = null;

function ensureSqliteDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  if (activeDb && activeDbPath && fs.existsSync(activeDbPath)) {
    return activeDb;
  }

  if (activeDb) {
    try {
      activeDb.close();
    } catch {
      // ignore
    }
    activeDb = null;
  }

  const db = new nativeSqliteMod.DatabaseSync(DB_FILE);
  db.exec(`
    CREATE TABLE IF NOT EXISTS stock_intel (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      stock_code         TEXT NOT NULL,
      query_keyword      TEXT NOT NULL,
      source             TEXT NOT NULL,
      source_label       TEXT NOT NULL,
      content_kind       TEXT NOT NULL DEFAULT 'raw_text',
      raw_title          TEXT NOT NULL,
      title              TEXT NOT NULL,
      raw_content        TEXT NOT NULL,
      clean_content      TEXT NOT NULL,
      structured_summary TEXT NOT NULL DEFAULT '',
      raw_payload        TEXT NOT NULL DEFAULT '',
      removed_chars      INTEGER NOT NULL DEFAULT 0,
      tags_removed       INTEGER NOT NULL DEFAULT 0,
      hot_score          INTEGER NOT NULL DEFAULT 50,
      url                TEXT NOT NULL,
      content_hash       TEXT NOT NULL UNIQUE,
      published_at       TEXT NOT NULL,
      fetched_at         TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_stock_intel_code ON stock_intel(stock_code);
    CREATE INDEX IF NOT EXISTS idx_stock_intel_pub ON stock_intel(published_at DESC);
  `);

  // 兼容旧版 .db 自动迁移补充新列
  const cols = db.prepare('PRAGMA table_info(stock_intel)').all().map((c) => c.name);
  if (!cols.includes('content_kind')) {
    db.exec("ALTER TABLE stock_intel ADD COLUMN content_kind TEXT NOT NULL DEFAULT 'raw_text'");
  }
  if (!cols.includes('structured_summary')) {
    db.exec("ALTER TABLE stock_intel ADD COLUMN structured_summary TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('raw_payload')) {
    db.exec("ALTER TABLE stock_intel ADD COLUMN raw_payload TEXT NOT NULL DEFAULT ''");
  }

  activeDb = db;
  activeDbPath = DB_FILE;
  return db;
}

function saveIntelItems(records) {
  if (!records || records.length === 0) {
    return { fetched: 0, inserted: 0, skipped: 0, engine: nativeSqliteMod ? 'sqlite3' : 'json-fallback' };
  }

  if (nativeSqliteMod) {
    const db = ensureSqliteDb();
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO stock_intel (
        stock_code, query_keyword, source, source_label, content_kind,
        raw_title, title, raw_content, clean_content, structured_summary, raw_payload,
        removed_chars, tags_removed, hot_score, url,
        content_hash, published_at, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let inserted = 0;
    let skipped = 0;

    db.exec('BEGIN TRANSACTION');
    try {
      for (const r of records) {
        const info = stmt.run(
          r.stock_code,
          r.query_keyword,
          r.source,
          r.source_label,
          r.content_kind || 'raw_text',
          r.raw_title,
          r.title,
          r.raw_content,
          r.clean_content,
          r.structured_summary || '',
          r.raw_payload || '',
          r.removed_chars,
          r.tags_removed,
          r.hot_score,
          r.url,
          r.content_hash,
          r.published_at,
          r.fetched_at
        );
        if (info.changes > 0) inserted += 1;
        else skipped += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return {
      fetched: records.length,
      inserted,
      skipped,
      engine: 'sqlite3 (backend/data/stock_intel.db)',
    };
  }

  // Fallback for Node < 22
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let store = { nextId: 1, items: [] };
  if (fs.existsSync(FALLBACK_JSON_FILE)) {
    try {
      store = JSON.parse(fs.readFileSync(FALLBACK_JSON_FILE, 'utf8'));
    } catch {
      store = { nextId: 1, items: [] };
    }
  }
  const existingHashes = new Set(store.items.map((x) => x.content_hash));
  let inserted = 0;
  let skipped = 0;
  for (const r of records) {
    if (existingHashes.has(r.content_hash)) {
      skipped += 1;
    } else {
      existingHashes.add(r.content_hash);
      store.items.push({ id: store.nextId++, ...r });
      inserted += 1;
    }
  }
  fs.writeFileSync(FALLBACK_JSON_FILE, JSON.stringify(store, null, 2), 'utf8');
  return {
    fetched: records.length,
    inserted,
    skipped,
    engine: 'json-store (Node <22 fallback)',
  };
}

function queryIntelItems({ query = '', source = 'all', sort = 'time', limit = 40 } = {}) {
  const cleanQ = String(query || '').trim();
  const normalizedCode = cleanQ.toUpperCase().replace(/^(SH|SZ|BJ)/, '').replace(/\.(SH|SZ|BJ|SS)$/, '');

  if (nativeSqliteMod) {
    const db = ensureSqliteDb();
    const where = [];
    const params = [];

    if (cleanQ) {
      where.push('(stock_code = ? OR query_keyword LIKE ? OR title LIKE ? OR clean_content LIKE ? OR structured_summary LIKE ?)');
      const likePat = `%${cleanQ}%`;
      params.push(normalizedCode, likePat, likePat, likePat, likePat);
    }

    if (source && source !== 'all') {
      where.push('source = ?');
      params.push(source);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql =
      sort === 'hot'
        ? 'ORDER BY hot_score DESC, published_at DESC, id DESC'
        : 'ORDER BY published_at DESC, id DESC';

    const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM stock_intel ${whereSql}`).get(...params);
    const rows = db
      .prepare(`SELECT * FROM stock_intel ${whereSql} ${orderSql} LIMIT ?`)
      .all(...params, Number(limit) || 40);

    const totalAllRow = db.prepare('SELECT COUNT(*) AS cnt FROM stock_intel').get();

    return {
      total: countRow?.cnt || 0,
      dbTotalRecords: totalAllRow?.cnt || 0,
      engine: 'sqlite3',
      items: rows,
    };
  }

  if (!fs.existsSync(FALLBACK_JSON_FILE)) {
    return { total: 0, dbTotalRecords: 0, engine: 'json-store', items: [] };
  }
  const store = JSON.parse(fs.readFileSync(FALLBACK_JSON_FILE, 'utf8'));
  let rows = store.items || [];
  const dbTotalRecords = rows.length;

  if (cleanQ) {
    rows = rows.filter(
      (r) =>
        r.stock_code === normalizedCode ||
        r.query_keyword?.includes(cleanQ) ||
        r.title?.includes(cleanQ) ||
        r.clean_content?.includes(cleanQ) ||
        r.structured_summary?.includes(cleanQ)
    );
  }
  if (source && source !== 'all') {
    rows = rows.filter((r) => r.source === source);
  }
  rows.sort((a, b) => {
    if (sort === 'hot' && b.hot_score !== a.hot_score) return b.hot_score - a.hot_score;
    return String(b.published_at).localeCompare(String(a.published_at));
  });

  return {
    total: rows.length,
    dbTotalRecords,
    engine: 'json-store',
    items: rows.slice(0, Number(limit) || 40),
  };
}

module.exports = {
  DB_FILE,
  saveIntelItems,
  queryIntelItems,
};
