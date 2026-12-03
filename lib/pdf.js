import PDFDocument from 'pdfkit';

export function createResultsPdf(state) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: 'La grande loterie de Noël - Résultats' } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const width = doc.page.width - 80;
    function header() {
      doc.rect(0, 0, doc.page.width, 90).fill('#103d32');
      doc.fillColor('#edd39a').font('Helvetica-Bold').fontSize(23).text('La grande loterie de Noël', 40, 25);
      doc.fillColor('#ffffff').font('Helvetica').fontSize(10).text('LE PALMARÈS DES GAGNANTS', 40, 58);
      doc.fillColor('#333333').fontSize(10).text(`${state.results.length} / ${state.totalPlayers} participants récompensés  |  ${state.remainingPrizes} lots restants`, 40, 107);
      doc.fontSize(9).fillColor('#666666').text(`Export du ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })} (heure de Paris)`, 40, 125);
      doc.rect(40, 150, width, 25).fill('#eee4cf');
      doc.fillColor('#103d32').font('Helvetica-Bold').fontSize(9);
      doc.text('N°', 48, 158);
      doc.text('PARTICIPANT', 80, 158);
      doc.text('LOT ATTRIBUÉ', 300, 158);
      return 183;
    }
    let y = header();
    const rows = [...state.results].sort((a, b) => a.player.localeCompare(b.player, 'fr'));
    for (const [index, row] of rows.entries()) {
      doc.font('Helvetica').fontSize(10);
      const nameHeight = doc.heightOfString(row.player, { width: 210 });
      const prizeLabel = `${row.prize}${row.reserved ? ' (réservé)' : ''}`;
      const height = Math.max(nameHeight, doc.heightOfString(prizeLabel, { width: width - 270 })) + 18;
      if (y + height > doc.page.height - 65) {
        doc.addPage();
        y = header();
      }
      if (index % 2 === 0) doc.rect(40, y - 5, width, height).fill('#f5f7f5');
      doc.font('Helvetica').fontSize(10);
      doc.fillColor('#777777').text(String(index + 1), 48, y, { width: 28 });
      doc.fillColor('#172e27').text(row.player, 80, y, { width: 210 });
      doc.text(prizeLabel, 300, y, { width: width - 270 });
      y += height;
    }
    if (!rows.length) doc.fillColor('#555555').text('Aucun tirage effectué pour le moment.', 48, y + 10);
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(8).fillColor('#666666').text(
        `Un seul lot par personne • Attributions réservées identifiées • Page ${i + 1} / ${pages.count}`,
        40, doc.page.height - 55, { width, align: 'center', lineBreak: false },
      );
    }
    doc.end();
  });
}
