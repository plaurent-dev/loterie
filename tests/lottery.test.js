import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { consumeExport, draw, getExportState, getPublicState, getState, loadCatalog, loadReservations, LotteryClosedError, normalize, openStore, parseLines, publicState } from '../lib/lottery.js';
import { createResultsPdf } from '../lib/pdf.js';
import PDFDocument from 'pdfkit';
import lotteryHandler from '../pages/api/lottery.js';

function request(revision = 0) {
  return { requestId: randomUUID(), revision };
}

function finish(db, catalog) {
  let state = getState(db, catalog);
  while (state.remainingPlayers) state = draw(db, catalog, request(state.results.length));
  return state;
}

function fixture(t, players, prizes, rules = []) {
  const directory = mkdtempSync(path.join(tmpdir(), 'loterie-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(path.join(directory, 'joueurs.csv'), players, 'utf8');
  writeFileSync(path.join(directory, 'lots.csv'), prizes, 'utf8');
  return { directory, catalog: loadCatalog(directory, rules) };
}

function memory(t) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  return db;
}

test('CSV sans en-tête : BOM, guillemets, blancs et doublons normalisés', (t) => {
  assert.deepEqual(parseLines('\uFEFF"Un ""beau"" lot"\r\n \r\n Senseo  \r\n'), ['Un "beau" lot', 'Senseo']);
  const { catalog } = fixture(t, '\uFEFFÉlodie MARTIN\r\n elodie   martin \r\nAutre personne\r\n', 'Lot 1\nLot 2\n');
  assert.equal(catalog.players.length, 2);
  assert.equal(catalog.duplicates.length, 1);
  assert.equal(catalog.players[0].name, 'Élodie MARTIN');
});

test('catalogue invalide : pas de lots, stock insuffisant ou réservation absente', (t) => {
  assert.throws(() => fixture(t, 'A', ''), /remplies/);
  assert.throws(() => fixture(t, 'A\nB', 'Lot'), /insuffisant/);
  assert.throws(() => fixture(t, 'A', 'Lot', [{ player: 'A', prize: 'Absent' }]), /Réservation introuvable/);
  assert.throws(() => fixture(t, 'A\nB', 'Lot\nLot', [{ player: 'A', prize: 'Lot' }, { player: 'A', prize: 'Lot' }]), /Plusieurs réservations/);
});

test('un tirage libre ne consomme jamais le lot réservé, même sélectionné en premier dans le CSV', (t) => {
  const { catalog } = fixture(t, 'LIBRE\nRÉSERVÉ', 'Précieux\nCommun', [{ player: 'RÉSERVÉ', prize: 'Précieux' }]);
  const db = memory(t);
  const first = draw(db, catalog, request(), () => 0);
  assert.equal(first.results.find((row) => row.player === 'LIBRE').prize, 'Commun');
  assert.equal(first.results[0].prize, 'Précieux');
  assert.equal(first.results[0].reserved, true);
  assert.equal(first.remainingPlayers, 0);
  assert.throws(() => draw(db, catalog, request(2)), LotteryClosedError);
});

test('idempotence et révision empêchent les doubles clics et tirages sur un état périmé', (t) => {
  const { catalog } = fixture(t, Array.from({ length: 21 }, (_, i) => `JOUEUR ${i}`).join('\n'), Array(22).fill('Lot').join('\n'));
  const db = memory(t);
  const firstRequest = request();
  draw(db, catalog, firstRequest);
  const retry = draw(db, catalog, firstRequest);
  assert.equal(retry.results.length, 10);
  assert.throws(() => draw(db, catalog, request(0)), /autre tirage/);
  assert.equal(getState(db, catalog).results.length, 10);
  draw(db, catalog, request(10));
  assert.equal(draw(db, catalog, firstRequest).results.length, 20);
  assert.throws(() => draw(db, catalog, { ...request(20), all: 'oui' }), /invalides/);
  assert.equal(getState(db, catalog).results.length, 20);
});

test('un échec pendant un tirage groupé annule toutes ses attributions', (t) => {
  const { catalog } = fixture(t, 'A\nB\nC', 'Lot\nLot\nLot');
  const db = memory(t);
  let picks = 0;
  assert.throws(() => draw(db, catalog, request(), () => {
    if (++picks === 3) throw new Error('Test de panne');
    return 0;
  }), /Test de panne/);
  assert.equal(getState(db, catalog).results.length, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM requests').get().count, 0);
  assert.equal(getState(db, catalog).lastDrawCount, 0);
  assert.equal(draw(db, catalog, request()).results.length, 3);
});

test('groupes de dix : pas de remise, dernier groupe réduit et groupe affiché persistant', (t) => {
  const players = Array.from({ length: 12 }, (_, i) => `JOUEUR ${i + 1}`).join('\n');
  const { catalog } = fixture(t, players, `Spécial\n${Array(14).fill('Commun').join('\n')}`, [{ player: 'JOUEUR 12', prize: 'Spécial' }]);
  const db = memory(t);
  const firstRequest = { ...request(), count: 10 };
  const first = draw(db, catalog, firstRequest, () => 0);
  assert.equal(first.drawnCount, 10);
  assert.equal(first.lastDrawCount, 10);
  assert.equal(first.remainingPlayers, 2);
  assert.ok(first.results.every((row) => row.prize === 'Commun'));
  assert.equal(getState(db, catalog).lastDrawCount, 10);
  assert.equal(draw(db, catalog, firstRequest).results.length, 10);
  for (const count of [0, 1, 2, 11, '10']) {
    assert.throws(() => draw(db, catalog, { ...request(10), count }), /invalides/);
  }
  assert.throws(() => draw(db, catalog, { ...request(10), all: true }), /invalides/);
  assert.equal(getState(db, catalog).results.length, 10);
  const last = draw(db, catalog, { ...request(10), count: 10 }, () => 0);
  assert.equal(last.drawnCount, 2);
  assert.equal(last.lastDrawCount, 2);
  assert.equal(last.results.length, 12);
  assert.equal(last.remainingPlayers, 0);
  assert.equal(last.remainingPrizes, 3);
  assert.equal(new Set(last.results.map((row) => row.playerId)).size, 12);
  assert.equal(new Set(last.results.map((row) => row.prizeId)).size, 12);
  assert.equal(last.results.find((row) => row.player === 'JOUEUR 12').prize, 'Spécial');
});

test('résultats persistants entre connexions et listes verrouillées après le premier tirage', (t) => {
  const { catalog, directory } = fixture(t, 'A\nB', 'Lot 1\nLot 2\nLot 3');
  const filename = path.join(directory, 'results.sqlite');
  const db = openStore(filename);
  const first = draw(db, catalog, request());
  db.close();
  const reopened = openStore(filename);
  try {
    assert.deepEqual(getState(reopened, catalog).results, first.results);
    const changedRules = loadCatalog(directory, [{ player: 'A', prize: 'Lot 1' }]);
    assert.throws(() => getPublicState(reopened, changedRules), (error) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /configuration a changé/);
      assert.doesNotMatch(error.message, /r[ée]serv/i);
      return true;
    });
    writeFileSync(path.join(directory, 'lots.csv'), 'Lot modifié\nLot 2\nLot 3');
    const changed = loadCatalog(directory, []);
    assert.throws(() => getState(reopened, changed), /configuration a changé/);
    assert.throws(() => draw(reopened, changed, request(first.results.length)), /configuration a changé/);
    assert.equal(getState(reopened, catalog).results.length, first.results.length);
  } finally {
    reopened.close();
  }
});

test('listes réelles : 100 loteries complètes, unicité et quatre attributions exactes', (t) => {
  const catalog = loadCatalog();
  assert.deepEqual(catalog.duplicates, ['DELATTRE THIERRY']);
  for (let run = 0; run < 100; run++) {
    const db = openStore(':memory:');
    try {
      const state = finish(db, catalog);
      assert.equal(state.results.length, catalog.players.length);
      assert.equal(new Set(state.results.map((row) => row.playerId)).size, catalog.players.length);
      assert.equal(new Set(state.results.map((row) => row.prizeId)).size, catalog.players.length);
      assert.equal(state.remainingPlayers, 0);
      assert.equal(state.remainingPrizes, catalog.prizes.length - catalog.players.length);
      assert.equal(state.results.filter((row) => row.reserved).length, 4);
      assert.equal(state.inventory.reduce((sum, item) => sum + item.remaining, 0), state.remainingPrizes);
      for (const rule of catalog.reserved) {
        const winner = state.results.find((row) => row.playerId === normalize(rule.player));
        assert.equal(normalize(winner.prize), normalize(rule.prize));
      }
    } finally {
      db.close();
    }
  }
});

test('configuration privée obligatoire, externe au code et validée sans valeur de secours', (t) => {
  const { directory } = fixture(t, 'A', 'Lot');
  const filename = path.join(directory, 'private.json');
  assert.throws(() => loadReservations(filename), /ENOENT/);
  writeFileSync(filename, '{"player":"A"}');
  assert.throws(() => loadReservations(filename), /configuration privée/);
  writeFileSync(filename, '[{"player":"A","prize":"Lot"}]');
  assert.deepEqual(loadReservations(filename), [{ player: 'A', prize: 'Lot' }]);
});

test('API publique : aucune configuration ou marque de réservation, fermeture après la fin', (t) => {
  const players = Array.from({ length: 12 }, (_, i) => `JOUEUR ${i + 1}`).join('\n');
  const { catalog } = fixture(t, players, Array(12).fill('Lot').join('\n'), [{ player: 'JOUEUR 1', prize: 'Lot' }]);
  const db = memory(t);
  const firstRequest = request();
  const first = draw(db, catalog, firstRequest, () => 0);
  const visible = publicState(first);
  assert.equal(visible.results.length, 10);
  assert.equal('reservations' in visible, false);
  assert.equal('exportToken' in visible, false);
  assert.ok(visible.results.every((row) => !('reserved' in row) && !('prizeId' in row)));
  const lastRequest = request(10);
  const last = draw(db, catalog, lastRequest, () => 0);
  assert.match(last.exportToken, /^[a-f0-9]{64}$/);
  assert.deepEqual(getPublicState(db, catalog), { locked: true });
  assert.throws(() => draw(db, catalog, firstRequest), LotteryClosedError);
  assert.throws(() => draw(db, catalog, request(12)), LotteryClosedError);
  assert.equal(draw(db, catalog, lastRequest).exportToken, last.exportToken);
});

test('PDF unique : autorisation du dernier tirage uniquement et consommation atomique persistante', (t) => {
  const { directory, catalog } = fixture(t, 'A\nB', 'Lot\nLot');
  const filename = path.join(directory, 'export.sqlite');
  const first = openStore(filename);
  const second = openStore(filename);
  try {
    const lastRequest = request();
    const last = draw(first, catalog, lastRequest);
    assert.throws(() => getExportState(first, catalog), LotteryClosedError);
    assert.throws(() => getExportState(first, catalog, '0'.repeat(64)), LotteryClosedError);
    assert.equal(getExportState(first, catalog, last.exportToken).results.length, 2);
    assert.equal(getExportState(second, catalog, last.exportToken).results.length, 2);
    consumeExport(first, last.exportToken);
    assert.throws(() => consumeExport(second, last.exportToken), LotteryClosedError);
    assert.throws(() => getExportState(second, catalog, last.exportToken), LotteryClosedError);
    assert.throws(() => draw(second, catalog, lastRequest), LotteryClosedError);
    assert.deepEqual(getPublicState(second, catalog), { locked: true });
    assert.ok(second.prepare("SELECT value FROM metadata WHERE key = 'exportedAt'").get().value);
  } finally {
    second.close();
    first.close();
  }
  const reopened = openStore(filename);
  try {
    assert.deepEqual(getPublicState(reopened, catalog), { locked: true });
  } finally {
    reopened.close();
  }
});

test('un tirage déjà terminé avant la mise à jour est fermé sans nouvel export', (t) => {
  const { catalog } = fixture(t, 'A', 'Lot');
  const db = memory(t);
  draw(db, catalog, request());
  db.exec("DELETE FROM metadata WHERE key IN ('exportToken', 'completionRequest')");
  assert.deepEqual(getPublicState(db, catalog), { locked: true });
  assert.throws(() => draw(db, catalog, request(1)), LotteryClosedError);
});

test('PDFKit génère un PDF vide et un palmarès complet sur plusieurs pages', async (t) => {
  const catalog = loadCatalog();
  const db = memory(t);
  const empty = await createResultsPdf(getState(db, catalog));
  assert.equal(empty.subarray(0, 5).toString(), '%PDF-');
  assert.equal([...empty.toString('latin1').matchAll(/\/Type \/Page\b/g)].length, 1);
  const state = finish(db, catalog);
  const pdf = await createResultsPdf(state);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const pages = [...pdf.toString('latin1').matchAll(/\/Type \/Page\b/g)].length;
  assert.ok(pages >= 4 && pages <= 8, `Pagination inattendue : ${pages}`);
  assert.ok(pdf.length > 10000);
  assert.ok(pdf.toString('latin1').trimEnd().endsWith('%%EOF'));
});

test('PDF : aucune mention de réservation dans les lots ou le pied de page', async (t) => {
  const text = t.mock.method(PDFDocument.prototype, 'text');
  await createResultsPdf({
    totalPlayers: 2,
    remainingPrizes: 0,
    results: [
      { player: 'JOUEUR A', prize: 'Cadeau test', reserved: true },
      { player: 'JOUEUR B', prize: 'Cadeau test', reserved: false },
    ],
  });
  const labels = text.mock.calls.map((call) => call.arguments[0]);
  assert.equal(labels.filter((label) => label === 'Cadeau test').length, 2);
  assert.ok(!labels.some((label) => /r[ée]serv/i.test(label)));
});

test('API : méthodes et origine invalide refusées avant toute mutation', () => {
  const response = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; return this; },
  };
  lotteryHandler({ method: 'DELETE', headers: {} }, response);
  assert.equal(response.code, 405);
  assert.equal(response.headers.Allow, 'GET, POST');
  for (const origin of ['https://un-autre-site.example', 'not a URL']) {
    lotteryHandler({ method: 'POST', headers: { origin, host: 'localhost:8888', 'content-type': 'application/json' } }, response);
    assert.equal(response.code, 403);
  }
});
