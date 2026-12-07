// Samakan tanggal jurnal balik LAMA dengan jurnal aslinya.
// Sejak Des 2026 reverseJournal memberi jurnal balik tanggal yang sama dengan
// jurnal aslinya (selama bulannya terbuka), supaya Jurnal Umum dan Neraca Saldo
// per tanggal selalu memuat pasangan asli + balik bersama. Jurnal balik yang dibuat
// sebelumnya masih bertanggal hari pembatalan — skrip ini memindahkannya.
// Hanya pasangan yang bulan asli DAN bulan jurnal baliknya sama-sama belum ditutup.
// Idempoten. Default hanya menampilkan: `npm run gl:redate-reversals`;
// terapkan dengan `npm run gl:redate-reversals -- --apply`.
require('dotenv').config();
const prisma = require('../config/database.js');
const { isPeriodOpen } = require('../modules/finance-accounting/accounting-period.service.js');

const apply = process.argv.includes('--apply');
const day = (date) => date.toISOString().slice(0, 10);

(async () => {
  let moved = 0;
  let locked = 0;
  try {
    const rows = await prisma.journalEntry.findMany({
      where: { reversalOfJournalEntryId: { not: null } },
      select: { id: true, journalCode: true, journalDate: true, reversalOf: { select: { journalCode: true, journalDate: true } } },
      orderBy: { id: 'asc' },
    });
    for (const row of rows) {
      const target = row.reversalOf.journalDate;
      if (day(row.journalDate) === day(target)) continue;
      const open = await prisma.$transaction(async (tx) => (await isPeriodOpen(tx, row.journalDate)) && isPeriodOpen(tx, target));
      if (!open) {
        locked += 1;
        console.log(`[GL] ${row.journalCode} dilewati: bulan ${day(row.journalDate)} atau ${day(target)} sudah ditutup`);
        continue;
      }
      console.log(`[GL] ${apply ? '' : '(lihat saja) '}${row.journalCode}: ${day(row.journalDate)} → ${day(target)} (membalik ${row.reversalOf.journalCode})`);
      if (apply) await prisma.journalEntry.update({ where: { id: row.id }, data: { journalDate: target } });
      moved += 1;
    }
    console.log(`[GL] ${moved} jurnal balik ${apply ? 'dipindahkan' : 'akan dipindahkan'}, ${locked} dilewati karena bulan tertutup`);
  } catch (err) {
    process.exitCode = 1;
    console.error(`[GL] gagal: ${err.message}`);
  } finally {
    await prisma.$disconnect();
  }
})();
