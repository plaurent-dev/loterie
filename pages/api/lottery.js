import { draw, getPublicState, loadCatalog, LotteryClosedError, LotteryError, openStore, publicState } from '../../lib/lottery.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ message: 'Méthode non autorisée.' });
  }
  if (req.method === 'POST') {
    const origin = req.headers.origin;
    if ((origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return res.status(403).json({ message: 'Requête non autorisée.' });
    }
  }
  let db;
  try {
    const catalog = loadCatalog();
    db = openStore();
    return res.status(200).json(req.method === 'POST' ? publicState(draw(db, catalog, req.body ?? {})) : getPublicState(db, catalog));
  } catch (error) {
    console.error('[lottery]', error);
    return res.status(error instanceof LotteryError ? error.status : 500).json({
      message: error instanceof LotteryError ? error.message : 'Impossible de lire ou sauvegarder le tirage. Consultez les journaux du serveur.',
      ...(error instanceof LotteryClosedError ? { locked: true } : {}),
    });
  } finally {
    db?.close();
  }
}
