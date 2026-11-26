const prisma = require('../../config/database.js');
const { httpError } = require('../../utils/error.js');
const { assertNotFuture, wibDateOf, todayDate } = require('../../utils/date.js');
const { nextDocumentNumber } = require('../../utils/document-number.js');
const { claimTransition } = require('../../utils/status-transition.js');
const { toNumber, toDateOnly, shapeActor, ACTOR_SELECT } = require('../../utils/shape.js');
const fileService = require('../file/file.service.js');
const { postJournal, reverseJournal } = require('../finance-accounting/journal.service.js');
const { ACCOUNTS } = require('../finance-accounting/accounts.js');

// ============================================================
// KASBON KARYAWAN TETAP (docs/claude_knowledge/plan-divisi-finance.md F30–F35).
//
//   submitted --Finance approve (= cair, bukti 1–10)--> approved   jurnal Dr Piutang Karyawan / Cr Kas
//   submitted --Finance tolak--> rejected          submitted --pengaju batal--> cancelled
//   approved --Finance void (belum terpotong di payroll aktif)--> voided   jurnal balik hari ini
//
// Nominal TIDAK diubah Finance (setuju atau tolak). Plafon: total kasbon belum lunas ≤ 100%
// gaji pokok berlaku. Pelunasan: potongan LUNAS di payroll berikutnya (payroll.service
// `syncAdvanceDeductions`); sisa utang dihitung dari potongan pada payroll `paid` — tidak
// disimpan, jadi payroll yang di-void otomatis mengembalikan utangnya.
//
// F29: Admin pengaju tidak boleh tahu nominal gaji, jadi pesan tolak plafon tanpa angka dan
// `limit` di detail hanya untuk pemegang `compensation:read`.
// ============================================================

const DOC_TYPE = 'KSB';
const DOC_PAD = 6;
const FILE_PREFIX = 'cash-advance-proofs';
const MIN_PROOFS = 1;
const MAX_PROOFS = 10;
// Payroll yang potongannya sudah "memesan" kasbon (belum tentu dibayar)
const RESERVING_PAYROLL_STATUSES = ['draft', 'finalized', 'paid'];

const round2 = (n) => Math.round(Number(n) * 100) / 100;

const ACTORS_INCLUDE = {
  employee: { select: { id: true, employeeCode: true, fullName: true, department: true, positionName: true, endDate: true } },
  requestedByUser: { select: ACTOR_SELECT },
  reviewedByUser: { select: ACTOR_SELECT },
  cancelledByUser: { select: ACTOR_SELECT },
  voidedByUser: { select: ACTOR_SELECT },
};
const DETAIL_INCLUDE = {
  ...ACTORS_INCLUDE,
  files: { include: { file: true }, orderBy: { id: 'asc' } },
  payrollDeductions: {
    include: { payrollItem: { select: { payroll: { select: { id: true, payrollCode: true, payrollYear: true, payrollMonth: true, status: true } } } } },
    orderBy: { id: 'asc' },
  },
};

/**
 * Potongan per kasbon: Map(id → { deducted, scheduled }). `deducted` = di payroll `paid`
 * (lunas sebesar itu); `scheduled` = di payroll draft/finalized (terpesan, belum dibayar).
 */
const deductionsOf = async (ids, client = prisma) => {
  const map = new Map(ids.map((id) => [id, { deducted: 0, scheduled: 0 }]));
  if (!ids.length) return map;
  const rows = await client.$queryRaw`
    SELECT c.cash_advance_id AS id,
      COALESCE(SUM(c.amount) FILTER (WHERE p.status = 'paid'), 0) AS deducted,
      COALESCE(SUM(c.amount) FILTER (WHERE p.status IN ('draft', 'finalized')), 0) AS scheduled
    FROM payroll_item_components c
    JOIN payroll_items i ON i.id = c.payroll_item_id
    JOIN payrolls p ON p.id = i.payroll_id
    WHERE c.cash_advance_id = ANY(${ids}::int[])
    GROUP BY c.cash_advance_id`;
  for (const r of rows) map.set(r.id, { deducted: toNumber(r.deducted), scheduled: toNumber(r.scheduled) });
  return map;
};

const balanceOf = (row, d) => {
  const amount = toNumber(row.amount);
  const outstanding = row.status === 'approved' ? round2(amount - d.deducted) : 0;
  return { deductedAmount: d.deducted, scheduledAmount: d.scheduled, outstandingAmount: outstanding, isSettled: row.status === 'approved' && outstanding <= 0 };
};

const shapeHeader = (row, d) => ({
  id: row.id,
  advanceCode: row.advanceCode,
  employee: row.employee,
  amount: toNumber(row.amount),
  reason: row.reason,
  status: row.status,
  ...balanceOf(row, d),
  requestedBy: shapeActor(row.requestedByUser),
  createdAt: row.createdAt,
  financeReviewedBy: shapeActor(row.reviewedByUser),
  financeReviewedAt: row.financeReviewedAt,
  financeNotes: row.financeNotes,
  disbursementDate: toDateOnly(row.disbursementDate),
  paymentMethod: row.paymentMethod,
  paymentReference: row.paymentReference,
  cancelledBy: shapeActor(row.cancelledByUser),
  cancelledAt: row.cancelledAt,
  cancelReason: row.cancelReason,
  voidedBy: shapeActor(row.voidedByUser),
  voidedAt: row.voidedAt,
  voidReason: row.voidReason,
});

// ============================================================
// Plafon
// ============================================================

/** Gaji pokok berlaku hari ini, atau null. */
const currentSalaryOf = async (tx, employeeId) => {
  const row = await tx.employeeCompensation.findFirst({
    where: { employeeId, effectiveStartDate: { lte: todayDate() } }, orderBy: { effectiveStartDate: 'desc' }, select: { baseSalary: true },
  });
  return row ? toNumber(row.baseSalary) : null;
};

/**
 * Pemakaian plafon satu karyawan: sisa kasbon approved + (opsional) pengajuan yang masih
 * submitted. Pemanggil yang menulis WAJIB sudah mengunci baris kasbon karyawan itu.
 */
const exposureOf = async (tx, employeeId, { includeSubmitted, excludeId = null }) => {
  const rows = await tx.cashAdvance.findMany({
    where: { employeeId, status: { in: includeSubmitted ? ['approved', 'submitted'] : ['approved'] }, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true, amount: true, status: true },
  });
  const d = await deductionsOf(rows.filter((r) => r.status === 'approved').map((r) => r.id), tx);
  return round2(rows.reduce((s, r) => s + (r.status === 'approved' ? toNumber(r.amount) - d.get(r.id).deducted : toNumber(r.amount)), 0));
};

/**
 * Serialisasi cek plafon & potongan payroll per karyawan: kunci baris KARYAWAN (kasbon
 * pertama belum punya baris untuk dikunci). NO KEY UPDATE tidak menahan insert ber-FK ke
 * karyawan (payroll_items). Banyak karyawan → urut id, sama di semua pemanggil.
 */
const lockEmployeeAdvances = (tx, employeeIds) => {
  const ids = [...new Set([].concat(employeeIds))].sort((a, b) => a - b);
  return ids.length ? tx.$queryRaw`SELECT id FROM employees WHERE id = ANY(${ids}::int[]) ORDER BY id FOR NO KEY UPDATE` : [];
};

const assertWithinLimit = async (tx, employeeId, amount, { includeSubmitted, excludeId }) => {
  const salary = await currentSalaryOf(tx, employeeId);
  if (salary === null) throw httpError('Karyawan belum punya gaji pokok yang berlaku — kasbon belum bisa diajukan', 409);
  const used = await exposureOf(tx, employeeId, { includeSubmitted, excludeId });
  // Tanpa angka: pengaju (Admin) tidak boleh menyimpulkan nominal gaji (F29)
  if (round2(used + amount) > salary) {
    throw httpError(`Kasbon melebihi plafon: total kasbon belum lunas${includeSubmitted ? ' dan yang sedang diajukan' : ''} tidak boleh lebih dari 100% gaji pokok bulanan`, 409);
  }
};

const limitInfo = async (row) => {
  const salary = await currentSalaryOf(prisma, row.employeeId);
  if (salary === null) return { baseSalary: null, otherOutstanding: null, available: null };
  const other = await exposureOf(prisma, row.employeeId, { includeSubmitted: false, excludeId: row.id });
  return { baseSalary: salary, otherOutstanding: other, available: round2(salary - other) };
};

// ============================================================
// Baca
// ============================================================

const findOrFail = async (id, client = prisma) => {
  const row = await client.cashAdvance.findUnique({ where: { id }, include: DETAIL_INCLUDE });
  if (!row) throw httpError(`Kasbon dengan ID ${id} tidak ditemukan`, 404);
  return row;
};

const list = async ({ page = 1, limit = 20, status, employeeId, outstanding, search }) => {
  const term = search?.trim();
  const where = {
    ...(status && { status }),
    ...(employeeId && { employeeId }),
    ...(outstanding !== undefined && { status: 'approved' }),
    ...(term && { OR: [
      { advanceCode: { contains: term, mode: 'insensitive' } },
      { employee: { fullName: { contains: term, mode: 'insensitive' } } },
      { employee: { employeeCode: { contains: term, mode: 'insensitive' } } },
    ] }),
  };
  // Filter "belum lunas" butuh saldo yang dihitung — saring setelah membaca (volume kecil)
  if (outstanding !== undefined) {
    const rows = await prisma.cashAdvance.findMany({ where, include: ACTORS_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const d = await deductionsOf(rows.map((r) => r.id));
    const shaped = rows.map((r) => shapeHeader(r, d.get(r.id))).filter((r) => (r.outstandingAmount > 0) === outstanding);
    return { data: shaped.slice((page - 1) * limit, page * limit), total: shaped.length, page, limit };
  }
  const [rows, total] = await Promise.all([
    prisma.cashAdvance.findMany({ where, include: ACTORS_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit }),
    prisma.cashAdvance.count({ where }),
  ]);
  const d = await deductionsOf(rows.map((r) => r.id));
  return { data: rows.map((r) => shapeHeader(r, d.get(r.id))), total, page, limit };
};

const getById = async (id, permissions = []) => {
  const row = await findOrFail(id);
  const [d, journals] = await Promise.all([
    deductionsOf([id]),
    prisma.journalEntry.findMany({
      where: { sourceType: 'cash_advance', sourceId: id },
      select: { id: true, journalCode: true, journalDate: true, reversalOfJournalEntryId: true }, orderBy: { id: 'asc' },
    }),
  ]);
  return {
    ...shapeHeader(row, d.get(id)),
    // Plafon menyingkap gaji — hanya untuk yang boleh melihat nominal gaji (F29)
    ...(permissions.includes('compensation:read') && row.status === 'submitted' && { limit: await limitInfo(row) }),
    deductions: row.payrollDeductions.map((c) => {
      const p = c.payrollItem.payroll;
      return { payrollId: p.id, payrollCode: p.payrollCode, period: `${p.payrollYear}-${String(p.payrollMonth).padStart(2, '0')}`, payrollStatus: p.status, amount: toNumber(c.amount) };
    }),
    proofs: row.files.map(({ file }) => {
      const { id: fileId, ...rest } = fileService.shapeFile(file);
      return { fileId, ...rest };
    }),
    journalEntries: journals.map((j) => ({ id: j.id, journalCode: j.journalCode, journalDate: toDateOnly(j.journalDate), isReversal: j.reversalOfJournalEntryId !== null })),
  };
};

// ============================================================
// Tulis
// ============================================================

const lockInStatus = async (tx, id, statuses, action) => {
  await tx.$queryRaw`SELECT id FROM cash_advances WHERE id = ${id} FOR UPDATE`;
  const row = await tx.cashAdvance.findUnique({ where: { id } });
  if (!row) throw httpError(`Kasbon dengan ID ${id} tidak ditemukan`, 404);
  if (!statuses.includes(row.status)) throw httpError(`Kasbon ${row.advanceCode} berstatus "${row.status}" — ${action} hanya untuk status ${statuses.join('/')}`, 409);
  return row;
};

const assertNotOwn = (row, userId, action) => {
  if (row.requestedBy === userId) throw httpError(`Anda mengajukan kasbon ini, jadi tidak boleh ${action} sendiri`, 403);
};

const create = async ({ employeeId, amount, reason }, userId) => {
  const value = round2(amount);
  const id = await prisma.$transaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { id: true, fullName: true, endDate: true } });
    if (!employee) throw httpError(`Karyawan dengan ID ${employeeId} tidak ditemukan`, 404);
    if (employee.endDate && employee.endDate < todayDate()) throw httpError(`${employee.fullName} sudah keluar — kasbon hanya untuk karyawan aktif`, 409);
    await lockEmployeeAdvances(tx, employeeId);
    await assertWithinLimit(tx, employeeId, value, { includeSubmitted: true });
    const advanceCode = await nextDocumentNumber(tx, DOC_TYPE, { pad: DOC_PAD });
    const row = await tx.cashAdvance.create({ data: { advanceCode, employeeId, amount: value, reason: reason.trim(), requestedBy: userId } });
    return row.id;
  });
  return getById(id);
};

/** Pengaju membatalkan selama Finance belum memutuskan. */
const cancel = async (id, { reason }, userId) => {
  await prisma.$transaction(async (tx) => {
    const row = await lockInStatus(tx, id, ['submitted'], 'pembatalan');
    if (row.requestedBy !== userId) throw httpError('Hanya pengaju yang boleh membatalkan kasbon ini', 403);
    await claimTransition(tx.cashAdvance, { id, status: 'submitted' }, { status: 'cancelled', cancelledBy: userId, cancelledAt: new Date(), cancelReason: reason.trim() });
  });
  return getById(id);
};

/**
 * Finance menyetujui = dana cair: tanggal cair (≤ hari ini, ≥ tanggal pengajuan), bukti 1–10,
 * jurnal Dr Piutang Karyawan / Cr Kas bertanggal cair. Nominal tidak bisa diubah.
 */
const approve = async (id, payload, uploads, user) => {
  const count = uploads?.length ?? 0;
  if (count < MIN_PROOFS || count > MAX_PROOFS) throw httpError(`Bukti pencairan wajib ${MIN_PROOFS}–${MAX_PROOFS} file`, 400);
  const head = await findOrFail(id);
  if (head.status !== 'submitted') throw httpError(`Kasbon ${head.advanceCode} berstatus "${head.status}" — hanya yang diajukan yang bisa disetujui`, 409);
  assertNotOwn(head, user.id, 'menyetujuinya');
  const disbursementDate = assertNotFuture(payload.disbursementDate, 'Tanggal cair');
  if (disbursementDate < wibDateOf(head.createdAt)) throw httpError(`Tanggal cair ${toDateOnly(disbursementDate)} sebelum tanggal pengajuan ${toDateOnly(wibDateOf(head.createdAt))}`, 400);

  await fileService.withUploadedFiles(uploads, { prefix: FILE_PREFIX, userId: user.id }, async (tx, files) => {
    await lockEmployeeAdvances(tx, head.employeeId); // urutan kunci sama dengan create & payroll
    const row = await lockInStatus(tx, id, ['submitted'], 'persetujuan');
    await assertWithinLimit(tx, row.employeeId, toNumber(row.amount), { includeSubmitted: false, excludeId: id });
    await claimTransition(tx.cashAdvance, { id, status: 'submitted' }, {
      status: 'approved', financeReviewedBy: user.id, financeReviewedAt: new Date(), financeNotes: payload.notes?.trim() || null,
      disbursementDate, paymentMethod: payload.paymentMethod || null, paymentReference: payload.paymentReference?.trim() || null,
    });
    await tx.cashAdvanceFile.createMany({ data: files.map((f) => ({ cashAdvanceId: id, fileId: f.id })) });
    const amount = toNumber(row.amount);
    await postJournal(tx, {
      sourceType: 'cash_advance', sourceId: id,
      journalDate: disbursementDate,
      description: `Kasbon ${row.advanceCode} — ${head.employee.fullName}`,
      lines: [{ account: ACCOUNTS.EMPLOYEE_ADVANCE, debit: amount }, { account: ACCOUNTS.CASH, credit: amount }],
      userId: user.id,
    });
  });
  return getById(id, user.permissions);
};

const reject = async (id, { notes }, user) => {
  await prisma.$transaction(async (tx) => {
    const row = await lockInStatus(tx, id, ['submitted'], 'penolakan');
    assertNotOwn(row, user.id, 'menolaknya');
    await claimTransition(tx.cashAdvance, { id, status: 'submitted' }, {
      status: 'rejected', financeReviewedBy: user.id, financeReviewedAt: new Date(), financeNotes: notes.trim(),
    });
  });
  return getById(id, user.permissions);
};

/**
 * Koreksi (F6): approved → voided + jurnal balik hari ini — hanya selama kasbon belum
 * dipotong di payroll aktif (draft/finalized/paid). Payroll itu harus dibatalkan/di-void dulu.
 */
const voidAdvance = async (id, { reason }, user) => {
  const head = await findOrFail(id);
  await prisma.$transaction(async (tx) => {
    // Kunci karyawan dulu — urutan sama dengan payroll yang sedang menyusun potongan kasbon
    await lockEmployeeAdvances(tx, head.employeeId);
    const row = await lockInStatus(tx, id, ['approved'], 'void');
    const used = await tx.payrollItemComponent.findFirst({
      where: { cashAdvanceId: id, payrollItem: { payroll: { status: { in: RESERVING_PAYROLL_STATUSES } } } },
      select: { payrollItem: { select: { payroll: { select: { payrollCode: true, status: true } } } } },
    });
    if (used) {
      const p = used.payrollItem.payroll;
      throw httpError(`Kasbon ${row.advanceCode} sudah dipotong di payroll ${p.payrollCode} (${p.status}) — batalkan/void payroll itu dulu`, 409);
    }
    await claimTransition(tx.cashAdvance, { id, status: 'approved' }, { status: 'voided', voidedBy: user.id, voidedAt: new Date(), voidReason: reason.trim() });
    await reverseJournal(tx, { sourceType: 'cash_advance', sourceId: id, reason: reason.trim(), userId: user.id });
  });
  return getById(id, user.permissions);
};

module.exports = {
  list, getById, create, cancel, approve, reject, voidAdvance,
  deductionsOf, lockEmployeeAdvances, RESERVING_PAYROLL_STATUSES, MAX_PROOFS,
};
