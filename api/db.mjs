import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function createMatchDb(dataPath) {
  const resolved = resolve(dataPath).replace(/\.json$/i, ".db");
  mkdirSync(dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved, { timeout: 5000 });

  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS match_state (
      id TEXT PRIMARY KEY,
      sequence INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      seq INTEGER PRIMARY KEY,
      fixture_number INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_balls_fixture_seq ON balls (fixture_number, seq);

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      fixture_number INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over INTEGER NOT NULL,
      bucket TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      scored_at INTEGER,
      points INTEGER,
      UNIQUE(user_id, fixture_number, innings, over)
    );

    CREATE TABLE IF NOT EXISTS chat (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      initials TEXT NOT NULL,
      tone INTEGER NOT NULL,
      text TEXT NOT NULL,
      at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_at ON chat (at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_user_at ON chat (user_id, at DESC);

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('epoch', ?)").run(randomBytes(8).toString("hex"));
  const epochRow = db.prepare("SELECT value FROM meta WHERE key = 'epoch'").get();
  const epoch = epochRow?.value ?? randomBytes(8).toString("hex");

  const stmts = {
    getAllUsers: db.prepare("SELECT id, email, name, role, password_hash AS passwordHash, points, correct_count AS correctCount FROM users"),
    insertUser: db.prepare("INSERT INTO users (id, email, name, role, password_hash, points, correct_count) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    updateUserScore: db.prepare("UPDATE users SET points = ?, correct_count = ? WHERE id = ?"),

    getMatchState: db.prepare("SELECT payload FROM match_state WHERE id = 'demo'"),
    upsertMatchState: db.prepare("INSERT INTO match_state (id, sequence, payload) VALUES ('demo', ?, ?) ON CONFLICT(id) DO UPDATE SET sequence = excluded.sequence, payload = excluded.payload"),

    insertBall: db.prepare("INSERT OR REPLACE INTO balls (seq, fixture_number, innings, over, payload) VALUES (?, ?, ?, ?, ?)"),
    updateBall: db.prepare("UPDATE balls SET payload = ? WHERE seq = ?"),
    getBallsSince: db.prepare("SELECT payload FROM balls WHERE seq > ? ORDER BY seq ASC"),
    getRecentBalls: db.prepare("SELECT payload FROM balls ORDER BY seq DESC LIMIT ?"),
    pruneOldFixtures: db.prepare("DELETE FROM balls WHERE fixture_number < ?"),

    getAllPredictions: db.prepare("SELECT user_id AS userId, fixture_number AS fixtureNumber, innings, over, bucket, created_at AS createdAt, scored_at AS scoredAt, points FROM predictions"),
    insertPrediction: db.prepare("INSERT INTO predictions (user_id, fixture_number, innings, over, bucket, created_at, scored_at, points) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)"),
    scorePrediction: db.prepare("UPDATE predictions SET points = ?, scored_at = ? WHERE user_id = ? AND fixture_number = ? AND innings = ? AND over = ?"),

    getRecentChat: db.prepare("SELECT id, user_id AS userId, name, initials, tone, text, at FROM chat ORDER BY at DESC LIMIT ?"),
    getRecentUserChatTimes: db.prepare("SELECT at FROM chat WHERE user_id = ? AND at >= ? ORDER BY at ASC"),
    insertChat: db.prepare("INSERT INTO chat (id, user_id, name, initials, tone, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    pruneOldChat: db.prepare("DELETE FROM chat WHERE id NOT IN (SELECT id FROM chat ORDER BY at DESC LIMIT 200)"),
  };

  return {
    db,
    getEpoch() {
      return epoch;
    },
    loadUsers() {
      return stmts.getAllUsers.all().map((row) => ({ ...row }));
    },
    insertUser(user) {
      stmts.insertUser.run(user.id, user.email, user.name, user.role, user.passwordHash, user.points ?? 0, user.correctCount ?? 0);
    },
    updateUserScore(user) {
      stmts.updateUserScore.run(user.points ?? 0, user.correctCount ?? 0, user.id);
    },
    loadMatchState() {
      const row = stmts.getMatchState.get();
      return row ? JSON.parse(row.payload) : null;
    },
    saveMatchState(match) {
      const { balls: _b, chat: _c, predictions: _p, ...core } = match;
      stmts.upsertMatchState.run(match.sequence, JSON.stringify(core));
    },
    insertBall(ball, fixtureNumber) {
      stmts.insertBall.run(ball.seq, fixtureNumber, ball.innings, ball.over, JSON.stringify(ball));
      if (fixtureNumber > 2) {
        stmts.pruneOldFixtures.run(fixtureNumber - 1);
      }
    },
    updateBall(ball) {
      stmts.updateBall.run(JSON.stringify(ball), ball.seq);
    },
    getBallsSince(since) {
      return stmts.getBallsSince.all(since).map((row) => JSON.parse(row.payload));
    },
    getRecentBalls(limit = 300) {
      return stmts.getRecentBalls.all(limit).reverse().map((row) => JSON.parse(row.payload));
    },
    loadPredictions() {
      return stmts.getAllPredictions.all().map((row) => ({ ...row }));
    },
    insertPrediction(pred) {
      stmts.insertPrediction.run(pred.userId, pred.fixtureNumber, pred.innings, pred.over, pred.bucket, pred.createdAt);
    },
    scorePrediction(pred) {
      stmts.scorePrediction.run(pred.points, pred.scoredAt, pred.userId, pred.fixtureNumber, pred.innings, pred.over);
    },
    loadRecentChat(limit = 100) {
      return stmts.getRecentChat.all(limit).reverse().map((row) => ({ ...row, mine: false }));
    },
    getRecentUserChatTimes(userId, sinceMs) {
      return stmts.getRecentUserChatTimes.all(userId, sinceMs).map((row) => row.at);
    },
    insertChat(message) {
      stmts.insertChat.run(message.id, message.userId, message.name, message.initials, message.tone, message.text, message.at);
      stmts.pruneOldChat.run();
    },
    close() {
      db.close();
    },
  };
}
