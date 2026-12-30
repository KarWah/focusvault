// Persistent state of the Google integration: config/tokens (settings table, keys `google.*`,
// secrets encrypted) and the local<->Google mapping table `google_links`.
const { db, getSetting, setSetting, deleteSetting } = require('../db');
const { encrypt, decrypt } = require('./secret');

db.exec(`
  CREATE TABLE IF NOT EXISTS google_links (
    kind TEXT NOT NULL,              -- 'todo' | 'event'
    localId INTEGER NOT NULL,
    calendarId TEXT NOT NULL,
    googleEventId TEXT NOT NULL,
    etag TEXT,                       -- etag of the last version we wrote or applied
    updatedLocal TEXT,               -- ISO time of the last local change (for last-writer-wins)
    updatedRemote TEXT,              -- Google 'updated' of the last version we wrote or applied
    hash TEXT,                       -- hash of the Google body last pushed for the local item
    PRIMARY KEY (kind, localId)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS google_links_event ON google_links (calendarId, googleEventId);
`);

const K = (k) => `google.${k}`;
const DEFAULTS = {
  clientId: null, clientSecretEnc: null, refreshTokenEnc: null, grantedScope: null, email: null,
  accessMode: 'minimal', calendarId: null, calendarOwned: false, calendarSummary: null,
  visibleCalendars: null, syncTasks: true, syncNotes: true, syncToken: null,
  lastSync: null, lastError: null, needsReconnect: false,
};

const state = {
  get: (k) => getSetting(K(k), DEFAULTS[k]),
  set: (k, v) => (v === undefined || v === null ? deleteSetting(K(k)) : setSetting(K(k), v)),
  getSecret: (k) => decrypt(getSetting(K(`${k}Enc`), null)),
  setSecret: (k, v) => (v ? setSetting(K(`${k}Enc`), encrypt(v)) : deleteSetting(K(`${k}Enc`))),
};

const st = {
  get: db.prepare('SELECT * FROM google_links WHERE kind = ? AND localId = ?'),
  byEvent: db.prepare('SELECT * FROM google_links WHERE calendarId = ? AND googleEventId = ?'),
  all: db.prepare('SELECT * FROM google_links'),
  upsert: db.prepare(`INSERT INTO google_links (kind, localId, calendarId, googleEventId, etag, updatedLocal, updatedRemote, hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(kind, localId) DO UPDATE SET calendarId = excluded.calendarId, googleEventId = excluded.googleEventId,
      etag = excluded.etag, updatedLocal = excluded.updatedLocal, updatedRemote = excluded.updatedRemote, hash = excluded.hash`),
  touch: db.prepare('UPDATE google_links SET updatedLocal = ? WHERE kind = ? AND localId = ?'),
  remove: db.prepare('DELETE FROM google_links WHERE kind = ? AND localId = ?'),
  clear: db.prepare('DELETE FROM google_links'),
};
const plain = (r) => (r ? { ...r } : null);

const links = {
  get: (kind, id) => plain(st.get.get(kind, id)),
  byEvent: (cal, eid) => plain(st.byEvent.get(cal, eid)),
  all: () => st.all.all().map(plain),
  save: (l) => st.upsert.run(l.kind, l.localId, l.calendarId, l.googleEventId, l.etag ?? null,
    l.updatedLocal ?? null, l.updatedRemote ?? null, l.hash ?? null),
  touch: (kind, id, at) => st.touch.run(at, kind, id),
  remove: (kind, id) => st.remove.run(kind, id),
  clear: () => st.clear.run(),
};

module.exports = { state, links };
