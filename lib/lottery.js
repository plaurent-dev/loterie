import { createHash, randomBytes, randomInt } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class LotteryError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

export class LotteryClosedError extends LotteryError {
  constructor() {
    super('Le tirage a déjà été effectué et ne peut pas être rejoué.', 410);
  }
}

export function loadReservations(filename = process.env.LOTTERY_RESERVATIONS_FILE || path.join(process.cwd(), '.data', 'reservations.json')) {
  const rules = JSON.parse(readFileSync(/* turbopackIgnore: true */ filename, 'utf8'));
  if (!Array.isArray(rules) || rules.some((rule) => !rule || typeof rule.player !== 'string' || !rule.player.trim() || typeof rule.prize !== 'string' || !rule.prize.trim())) {
    throw new Error('Le fichier de configuration privée doit contenir une liste de couples player / prize valides.');
  }
  return rules;
}

export function normalize(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

export function parseLines(text) {
  return text.replace(/^\uFEFF/, '').split(/\r?\n/).map((line) => {
    const value = line.trim();
    return /^"(?:[^"]|"")*"$/.test(value) ? value.slice(1, -1).replace(/""/g, '"').trim() : value;
  }).filter(Boolean);
}

export function loadCatalog(directory = process.cwd(), rules = loadReservations()) {
  const rawPlayers = parseLines(readFileSync(path.join(directory, 'joueurs.csv'), 'utf8'));
  const rawPrizes = parseLines(readFileSync(path.join(directory, 'lots.csv'), 'utf8'));
  const duplicates = [];
  const seen = new Set();
  const players = rawPlayers.filter((name) => {
    const key = normalize(name);
    if (seen.has(key)) {
      duplicates.push(name);
      return false;
    }
    seen.add(key);
    return true;
  }).map((name) => ({ id: normalize(name), name }));
  const prizes = rawPrizes.map((name, index) => ({ id: index + 1, name }));
  if (!players.length || !prizes.length) throw new LotteryError('Les listes de joueurs et de lots doivent être remplies.');
  if (prizes.length < players.length) throw new LotteryError('Le nombre de lots est insuffisant pour offrir un lot à chaque personne.');

  const reserved = [];
  for (const rule of rules) {
    const player = players.find((item) => item.id === normalize(rule.player));
    const prize = prizes.find((item) => normalize(item.name) === normalize(rule.prize) && !reserved.some((r) => r.prizeId === item.id));
    if (!player || !prize) throw new Error(`Réservation introuvable dans les CSV : ${rule.player} / ${rule.prize}.`);
    if (reserved.some((item) => item.playerId === player.id)) throw new Error(`Plusieurs réservations pour ${player.name}.`);
    reserved.push({ playerId: player.id, prizeId: prize.id, player: player.name, prize: prize.name });
  }
  const fingerprint = createHash('sha256').update(JSON.stringify({ players, prizes, reserved })).digest('hex');
  return { players, prizes, reserved, duplicates, fingerprint };
}

export function openStore(filename = path.join(process.env.LOTTERY_DATA_DIR || path.join(process.cwd(), '.data'), 'lottery.sqlite')) {
  if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS draws (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT,
      playerId TEXT NOT NULL UNIQUE,
      player TEXT NOT NULL,
      prizeId INTEGER NOT NULL UNIQUE,
      prize TEXT NOT NULL,
      reserved INTEGER NOT NULL,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, count INTEGER NOT NULL);
  `);
  return db;
}

function assertCatalog(db, catalog) {
  const saved = db.prepare("SELECT value FROM metadata WHERE key = 'catalog'").get();
  if (saved && saved.value !== catalog.fingerprint) {
    throw new LotteryError('Les CSV ou les réservations ont changé depuis le premier tirage. Restaurez les listes initiales avant de continuer.');
  }
}

export function getState(db, catalog) {
  assertCatalog(db, catalog);
  const results = db.prepare('SELECT * FROM draws ORDER BY sequence DESC').all().map((row) => ({ ...row, reserved: Boolean(row.reserved) }));
  const used = new Set(results.map((row) => row.prizeId));
  const inventory = new Map();
  for (const prize of catalog.prizes) {
    const entry = inventory.get(prize.name) || { name: prize.name, total: 0, remaining: 0 };
    entry.total++;
    if (!used.has(prize.id)) entry.remaining++;
    inventory.set(prize.name, entry);
  }
  return {
    totalPlayers: catalog.players.length,
    totalPrizes: catalog.prizes.length,
    remainingPlayers: catalog.players.length - results.length,
    remainingPrizes: catalog.prizes.length - results.length,
    results,
    lastDrawCount: Number(db.prepare("SELECT value FROM metadata WHERE key = 'lastDrawCount'").get()?.value ?? (results.length ? 1 : 0)),
    inventory: [...inventory.values()],
    reservations: catalog.reserved,
    duplicates: catalog.duplicates,
  };
}

export function publicState(state) {
  return {
    totalPlayers: state.totalPlayers,
    totalPrizes: state.totalPrizes,
    remainingPlayers: state.remainingPlayers,
    remainingPrizes: state.remainingPrizes,
    lastDrawCount: state.lastDrawCount,
    inventory: state.inventory,
    results: state.results.map(({ sequence, player, prize }) => ({ sequence, player, prize })),
    ...(state.exportToken ? { exportToken: state.exportToken } : {}),
  };
}

export function getPublicState(db, catalog) {
  const state = getState(db, catalog);
  return state.remainingPlayers ? publicState(state) : { locked: true };
}

export function getExportState(db, catalog, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new LotteryClosedError();
  const saved = db.prepare("SELECT value FROM metadata WHERE key = 'exportToken'").get();
  if (!saved?.value || saved.value !== token) throw new LotteryClosedError();
  const state = getState(db, catalog);
  if (state.remainingPlayers) throw new LotteryClosedError();
  return state;
}

export function consumeExport(db, token) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const updated = db.prepare("UPDATE metadata SET value = '' WHERE key = 'exportToken' AND value = ? AND value <> ''").run(token);
    if (!updated.changes) throw new LotteryClosedError();
    db.prepare("INSERT INTO metadata (key, value) VALUES ('exportedAt', ?)").run(new Date().toISOString());
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function draw(db, catalog, { requestId, revision, all = false, count = 10 }, pick = randomInt) {
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId) || !Number.isSafeInteger(revision) || revision < 0 || all !== false || count !== 10) {
    throw new LotteryError('Paramètres de tirage invalides.', 400);
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    assertCatalog(db, catalog);
    const previous = db.prepare('SELECT count FROM requests WHERE id = ?').get(requestId);
    const state = getState(db, catalog);
    const exportToken = db.prepare("SELECT value FROM metadata WHERE key = 'exportToken'").get()?.value;
    const completionRequest = db.prepare("SELECT value FROM metadata WHERE key = 'completionRequest'").get()?.value;
    if (!state.remainingPlayers && (!exportToken || completionRequest !== requestId)) throw new LotteryClosedError();
    if (previous) {
      db.exec('COMMIT');
      return { ...state, drawnCount: previous.count, ...(!state.remainingPlayers ? { exportToken } : {}) };
    }
    if (revision !== state.results.length) throw new LotteryError('Un autre tirage a eu lieu. Actualisez la liste avant de relancer.');
    const usedPlayers = new Set(state.results.map((row) => row.playerId));
    const usedPrizes = new Set(state.results.map((row) => row.prizeId));
    const players = catalog.players.filter((player) => !usedPlayers.has(player.id));
    const prizes = catalog.prizes.filter((prize) => !usedPrizes.has(prize.id));
    const reservedPrizeIds = new Set(catalog.reserved.map((rule) => rule.prizeId));
    const drawCount = Math.min(10, players.length);
    const insert = db.prepare('INSERT INTO draws (playerId, player, prizeId, prize, reserved, createdAt) VALUES (?, ?, ?, ?, ?, ?)');
    db.prepare("INSERT OR IGNORE INTO metadata (key, value) VALUES ('catalog', ?)").run(catalog.fingerprint);
    for (let i = 0; i < drawCount; i++) {
      const [player] = players.splice(pick(players.length), 1);
      const rule = catalog.reserved.find((item) => item.playerId === player.id);
      const available = prizes.filter((prize) => !reservedPrizeIds.has(prize.id));
      const prize = rule ? prizes.find((item) => item.id === rule.prizeId) : available[pick(available.length)];
      if (!prize) throw new LotteryError('Aucun lot disponible pour cette attribution.');
      prizes.splice(prizes.findIndex((item) => item.id === prize.id), 1);
      insert.run(player.id, player.name, prize.id, prize.name, rule ? 1 : 0, new Date().toISOString());
    }
    db.prepare("INSERT INTO metadata (key, value) VALUES ('lastDrawCount', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(drawCount));
    db.prepare('INSERT INTO requests (id, count) VALUES (?, ?)').run(requestId, drawCount);
    const result = { ...getState(db, catalog), drawnCount: drawCount };
    if (!result.remainingPlayers) {
      result.exportToken = randomBytes(32).toString('hex');
      db.prepare("INSERT INTO metadata (key, value) VALUES ('exportToken', ?)").run(result.exportToken);
      db.prepare("INSERT INTO metadata (key, value) VALUES ('completionRequest', ?)").run(requestId);
    }
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
