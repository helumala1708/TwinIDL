"""SQLite repository. Every statement on user data is scoped by user_id."""
import json
import sqlite3
import threading
import time

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA secure_delete = ON;
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL, name TEXT NOT NULL, created REAL NOT NULL, failures INTEGER NOT NULL DEFAULT 0, locked_until REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created REAL NOT NULL, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS docs (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, value TEXT NOT NULL, updated REAL NOT NULL, PRIMARY KEY (user_id, key));
CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, data TEXT NOT NULL, due REAL, status TEXT NOT NULL, created REAL NOT NULL, updated REAL NOT NULL);
CREATE INDEX IF NOT EXISTS items_user ON items(user_id, status, due);
CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at REAL NOT NULL, kind TEXT NOT NULL, item_id TEXT, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS history_user ON history(user_id, at);
"""


class Store:
    def __init__(self, path):
        self.path = path
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self.lock = threading.RLock()

    def q(self, sql, *a):
        with self.lock:
            return self.db.execute(sql, a).fetchall()

    def x(self, sql, *a):
        with self.lock:
            return self.db.execute(sql, a).rowcount

    # ---- documents
    def get_doc(self, user_id, key):
        r = self.q('SELECT value FROM docs WHERE user_id=? AND key=?', user_id, key)
        return json.loads(r[0]['value']) if r else None

    def put_doc(self, user_id, key, value):
        self.x('INSERT INTO docs VALUES (?,?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value, updated=excluded.updated', user_id, key, json.dumps(value), time.time())

    def delete_doc(self, user_id, key):
        self.x('DELETE FROM docs WHERE user_id=? AND key=?', user_id, key)

    # ---- items: reminders and tasks
    def put_item(self, user_id, item_id, kind, data, due, status):
        now = time.time()
        n = self.x('UPDATE items SET kind=?, data=?, due=?, status=?, updated=? WHERE id=? AND user_id=?', kind, json.dumps(data), due, status, now, item_id, user_id)
        if not n:
            self.x('INSERT INTO items VALUES (?,?,?,?,?,?,?,?)', item_id, user_id, kind, json.dumps(data), due, status, now, now)

    @staticmethod
    def _item(r):
        return dict(json.loads(r['data']), id=r['id'], kind=r['kind'], due=r['due'], status=r['status'], created=r['created'], updated=r['updated'])

    def get_item(self, user_id, item_id):
        r = self.q('SELECT * FROM items WHERE id=? AND user_id=?', item_id, user_id)
        return self._item(r[0]) if r else None

    def items(self, user_id, status=None):
        return [self._item(r) for r in (self.q('SELECT * FROM items WHERE user_id=? AND status=? ORDER BY due IS NULL, due', user_id, status) if status else self.q('SELECT * FROM items WHERE user_id=? ORDER BY due IS NULL, due', user_id))]

    def due(self, user_id, now):
        return [self._item(r) for r in self.q("SELECT * FROM items WHERE user_id=? AND status='open' AND due IS NOT NULL AND due<=? ORDER BY due", user_id, now)]

    def delete_item(self, user_id, item_id):
        return self.x('DELETE FROM items WHERE id=? AND user_id=?', item_id, user_id)

    def log(self, user_id, kind, item_id=None, **data):
        self.x('INSERT INTO history(user_id,at,kind,item_id,data) VALUES (?,?,?,?,?)', user_id, time.time(), kind, item_id, json.dumps(data))

    def history(self, user_id, limit=200, since=0.0):
        return [dict(json.loads(r['data']), at=r['at'], kind=r['kind'], itemId=r['item_id']) for r in self.q('SELECT * FROM history WHERE user_id=? AND at>=? ORDER BY at DESC LIMIT ?', user_id, since, limit)]

    def clear_history(self, user_id):
        self.x('DELETE FROM history WHERE user_id=?', user_id)

    # ---- everything about one person
    def export_user(self, user_id):
        u = self.q('SELECT email,name,created FROM users WHERE id=?', user_id)[0]
        return dict(account=dict(u), documents={r['key']: json.loads(r['value']) for r in self.q("SELECT key,value FROM docs WHERE user_id=? AND key NOT LIKE 'secret:%' AND key NOT IN ('state')", user_id)}, items=self.items(user_id), history=self.history(user_id, 10000))

    def delete_user(self, user_id):
        with self.lock:
            self.x('DELETE FROM users WHERE id=?', user_id)      # cascades to every other table
            self.db.execute('PRAGMA wal_checkpoint(TRUNCATE)')
            self.db.execute('VACUUM')
