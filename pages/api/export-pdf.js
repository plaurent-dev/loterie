import { consumeExport, getExportState, loadCatalog, LotteryClosedError, LotteryError, openStore } from '../../lib/lottery.js';
import { createResultsPdf } from '../../lib/pdf.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ message: 'Méthode non autorisée.' });
  }
  const origin = req.headers.origin;
  if ((origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) || req.headers['content-type']?.split(';')[0] !== 'application/json') {
    return res.status(403).json({ message: 'Requête non autorisée.' });
  }
  let db;
  try {
    db = openStore();
    const token = req.body?.token;
    const state = getExportState(db, loadCatalog(), token);
    const pdf = await createResultsPdf(state);
    consumeExport(db, token);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="palmares-loterie-noel.pdf"');
    return res.send(pdf);
  } catch (error) {
    console.error('[export-pdf]', error);
    return res.status(error instanceof LotteryError ? error.status : 500).json({
      message: error instanceof LotteryError ? error.message : 'Impossible de générer le PDF.',
      ...(error instanceof LotteryClosedError ? { locked: true } : {}),
    });
  } finally {
    db?.close();
  }
}
