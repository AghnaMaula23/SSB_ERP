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
// KASBON KARYAWAN TETAP & PEKERJA HARIAN (docs/claude_knowledge/plan-divisi-finance.md F30–F35).
//
//   submitted --Finance approve (= cair, bukti 1–10)--> approved   jurnal Dr Piutang Karyawan / Cr Kas
//   submitted --Finance tolak--> rejected          submitted --pengaju batal--> cancelled
//   approved --Finance void (belum terpotong gaji/upah aktif)--> voided   jurnal balik hari ini
//
// Peminjam = karyawan tetap XOR pekerja harian (CHECK num_nonnulls). Nominal TIDAK diubah Finance.
// Plafon total kasbon belum lunas (F32/F35):
//   karyawan — ≤ 100% gaji pokok berlaku;
//   pekerja  — ≤ 7 × upah harian tertinggi dari penugasan aktif.
// Pelunasan selalu penuh di pembayaran berikutnya:
//   karyawan — komponen potongan payroll (payroll.service `syncAdvanceDeductions`); lunas = payroll `paid`;
//   pekerja  — potongan disalin ke klaim upah saat klaim dibuat (`snapshotClaimDeductions`);
//              lunas = klaim punya bukti bayar `validated`.
// Sisa utang dihitung dari potongan yang lunas — tidak disimpan, jadi payroll/bukti yang di-void
// otomatis mengembalikan utangnya.
//
// F29: Admin pengaju tidak boleh tahu nominal gaji, jadi pesan tolak plafon tanpa angka dan
// `limit` di detail hanya untuk pemegang `compensation:read`.
// ============================================================

const DOC_TYPE = 'KSB';
const DOC_PAD = 6;
const FILE_PREFIX = 'cash-advance-proofs';
const MIN_PROOFS = 1;
const MAX_PROOFS = 10;
const WORKER_LIMIT_DAYS = 7;
// Payroll / klaim upah yang potongannya sudah "memesan" kasbon (belum tentu dibayar)
const RESERVING_PAYROLL_STATUSES = ['draft', 'finalized', 'paid'];
const RESERVING_CLAIM_STATUSES = ['submitted', 'waiting_finance_approval', 'approved'];

const round2 = (n) => Math.round(Number(n) * 100) / 100;

const ACTORS_INCLUDE = {
  employee: { select: { id: true, employeeCode: true, fullName: true, department: true, positionName: true, endDate: true } },
  projectWorker: { select: { id: true, workerCode: true, fullName: true, defaultRole: true } },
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
  claimDeductions: {
    include: { claim: { select: { id: true, claimCode: true, periodStart: true, periodEnd: true, status: true,
      paymentProofs: { where: { status: 'validated' }, select: { id: true } } } } },
    orderBy: { id: 'asc' },
  },
};

// ============================================================
// Peminjam
// ============================================================

const borrowerOf = (row) => (row.employeeId ? { kind: 'employee', id: row.employeeId } : { kind: 'worker', id: row.projectWorkerId });
const borrowerWhere = (b) => (b.kind === 'employee' ? { employeeId: b.id } : { projectWorkerId: b.id });
const borrowerName = (row) => row.employee?.fullName ?? row.projectWorker?.fullName;

/**
 * Serialisasi cek plafon & potongan payroll per karyawan: kunci baris KARYAWAN (kasbon
 * pertama belum punya baris untuk dikunci). NO KEY UPDATE tidak menahan insert ber-FK ke
 * karyawan (payroll_items). Banyak karyawan → urut id, sama di semua pemanggil.
 */
const lockEmployeeAdvances = (tx, employeeIds) => {
  const ids = [...new Set([].concat(employeeIds))].sort((a, b) => a - b);
  return ids.length ? tx.$queryRaw`SELECT id FROM employees WHERE id = ANY(${ids}::int[]) ORDER BY id FOR NO KEY UPDATE` : [];
};

/**
 * Serialisasi cek plafon kasbon pekerja (ajukan & setujui). Klaim upah TIDAK mengunci pekerja —
 * ia mengunci baris kasbon (`snapshotClaimDeductions`), sama dengan void, jadi tidak ada siklus
 * dengan kunci project_workers FOR UPDATE milik labor-log.
 */
const lockBorrower = (tx, b) => (b.kind === 'employee'
  ? lockEmployeeAdvances(tx, b.id)
  : tx.$queryRaw`SELECT id FROM project_workers WHERE id = ${b.id} FOR NO KEY UPDATE`);

// ============================================================
// Potongan & saldo
// ============================================================

/**
 * Potongan per kasbon: Map(id → { deducted, scheduled }). `deducted` = sudah lunas (payroll
 * `paid` / klaim berbukti bayar `validated`); `scheduled` = terpesan payroll draft/finalized atau
 * klaim aktif yang belum lunas.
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
    GROUP BY c.cash_advance_id
    UNION ALL
    SELECT d.cash_advance_id,
      COALESCE(SUM(d.amount) FILTER (WHERE x.paid), 0),
      COALESCE(SUM(d.amount) FILTER (WHERE NOT x.paid AND c.status::text = ANY(${RESERVING_CLAIM_STATUSES}::text[])), 0)
    FROM field_labor_wage_claim_deductions d
    JOIN field_labor_wage_claims c ON c.id = d.field_labor_wage_claim_id
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM field_labor_wage_payment_proofs pp
      WHERE pp.field_labor_wage_claim_id = c.id AND pp.status = 'validated') AS paid) x
    WHERE d.cash_advance_id = ANY(${ids}::int[])
    GROUP BY d.cash_advance_id`;
  for (const r of rows) {
    const cur = map.get(r.id);
    map.set(r.id, { deducted: round2(cur.deducted + toNumber(r.deducted)), scheduled: round2(cur.scheduled + toNumber(r.scheduled)) });
  }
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
  borrowerType: row.employeeId ? 'employee' : 'worker',
  employee: row.employee ?? null,
  projectWorker: row.projectWorker ?? null,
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

/** Dasar plafon hari ini: { amount, baseSalary? , dailyWage? } atau null bila tidak ada. */
const limitBaseOf = async (tx, b) => {
  if (b.kind === 'employee') {
    const row = await tx.employeeCompensation.findFirst({
      where: { employeeId: b.id, effectiveStartDate: { lte: todayDate() } }, orderBy: { effectiveStartDate: 'desc' }, select: { baseSalary: true },
    });
    return row ? { amount: toNumber(row.baseSalary), baseSalary: toNumber(row.baseSalary) } : null;
  }
  // Pekerja bisa bertugas di beberapa tahapan dengan upah berbeda — pakai yang tertinggi (F35)
  const { _max } = await tx.subProjectWorkerAssignment.aggregate({
    where: { projectWorkerId: b.id, OR: [{ endDate: null }, { endDate: { gte: todayDate() } }] }, _max: { dailyWage: true },
  });
  if (_max.dailyWage === null) return null;
  const dailyWage = toNumber(_max.dailyWage);
  return { amount: round2(dailyWage * WORKER_LIMIT_DAYS), dailyWage };
};

const LIMIT_TEXT = {
  employee: { none: 'Karyawan belum punya gaji pokok yang berlaku — kasbon belum bisa diajukan', rule: '100% gaji pokok bulanan' },
  worker: { none: 'Pekerja tidak sedang bertugas di tahapan mana pun — kasbon belum bisa diajukan', rule: `upah ${WORKER_LIMIT_DAYS} hari (upah harian penugasan aktif tertinggi)` },
};

/**
 * Pemakaian plafon satu peminjam: sisa kasbon approved + (opsional) pengajuan yang masih
 * submitted. Pemanggil yang menulis WAJIB sudah mengunci peminjam (lockBorrower).
 */
const exposureOf = async (tx, b, { includeSubmitted, excludeId = null }) => {
  const rows = await tx.cashAdvance.findMany({
    where: { ...borrowerWhere(b), status: { in: includeSubmitted ? ['approved', 'submitted'] : ['approved'] }, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true, amount: true, status: true },
  });
  const d = await deductionsOf(rows.filter((r) => r.status === 'approved').map((r) => r.id), tx);
  return round2(rows.reduce((s, r) => s + (r.status === 'approved' ? toNumber(r.amount) - d.get(r.id).deducted : toNumber(r.amount)), 0));
};

const assertWithinLimit = async (tx, b, amount, { includeSubmitted, excludeId }) => {
  const base = await limitBaseOf(tx, b);
  if (base === null) throw httpError(LIMIT_TEXT[b.kind].none, 409);
  const used = await exposureOf(tx, b, { includeSubmitted, excludeId });
  // Tanpa angka: pengaju (Admin) tidak boleh menyimpulkan nominal gaji (F29)
  if (round2(used + amount) > base.amount) {
    throw httpError(`Kasbon melebihi plafon: total kasbon belum lunas${includeSubmitted ? ' dan yang sedang diajukan' : ''} tidak boleh lebih dari ${LIMIT_TEXT[b.kind].rule}`, 409);
  }
};

const limitInfo = async (row) => {
  const b = borrowerOf(row);
  const base = await limitBaseOf(prisma, b);
  if (base === null) return { basis: b.kind === 'employee' ? 'base_salary' : 'weekly_wage', limitAmount: null, otherOutstanding: null, available: null };
  const other = await exposureOf(prisma, b, { includeSubmitted: false, excludeId: row.id });
  return {
    basis: b.kind === 'employee' ? 'base_salary' : 'weekly_wage',
    limitAmount: base.amount,
    ...(b.kind === 'employee' ? { baseSalary: base.baseSalary } : { dailyWage: base.dailyWage, days: WORKER_LIMIT_DAYS }),
    otherOutstanding: other,
    available: round2(base.amount - other),
  };
};

// ============================================================
// Potongan klaim upah pekerja (F35) — dipanggil labor-wage-claim.service.create
// ============================================================

/**
 * Di DALAM transaksi pembuatan klaim (item sudah tersimpan): salin potongan kasbon pekerja.
 * Per pekerja: kasbon approved urut tanggal cair, sebesar sisa yang belum terpesan klaim aktif
 * lain, dibatasi total upah orang itu di klaim ini. Mengunci baris kasbon FOR UPDATE (urut id)
 * supaya void/klaim lain yang bersamaan antre.
 */
const snapshotClaimDeductions = async (tx, claimId) => {
  const wages = await tx.$queryRaw`
    SELECT project_worker_id AS worker_id, SUM(daily_wage + overtime_amount) AS total
    FROM field_labor_wage_claim_items WHERE field_labor_wage_claim_id = ${claimId}
    GROUP BY project_worker_id`;
  if (!wages.length) return [];
  const locked = await tx.$queryRaw`
    SELECT id, advance_code, project_worker_id, amount, disbursement_date FROM cash_advances
    WHERE project_worker_id = ANY(${wages.map((w) => w.worker_id)}::int[]) AND status = 'approved'
    ORDER BY id FOR UPDATE`;
  if (!locked.length) return [];
  const reservedRows = await tx.$queryRaw`
    SELECT d.cash_advance_id AS id, SUM(d.amount) AS amount
    FROM field_labor_wage_claim_deductions d
    JOIN field_labor_wage_claims c ON c.id = d.field_labor_wage_claim_id
    WHERE d.cash_advance_id = ANY(${locked.map((a) => a.id)}::int[])
      AND c.status::text = ANY(${RESERVING_CLAIM_STATUSES}::text[]) AND c.id <> ${claimId}
    GROUP BY d.cash_advance_id`;
  const reserved = new Map(reservedRows.map((r) => [r.id, toNumber(r.amount)]));
  const advances = [...locked].sort((a, b) => (a.disbursement_date - b.disbursement_date) || (a.id - b.id));

  const rows = [];
  for (const w of wages) {
    let available = round2(toNumber(w.total));
    for (const adv of advances.filter((a) => a.project_worker_id === w.worker_id)) {
      const take = round2(Math.min(toNumber(adv.amount) - (reserved.get(adv.id) ?? 0), available));
      if (take <= 0) continue;
      rows.push({ fieldLaborWageClaimId: claimId, cashAdvanceId: adv.id, amount: take });
      available = round2(available - take);
    }
  }
  if (rows.length) await tx.fieldLaborWageClaimDeduction.createMany({ data: rows });
  return rows;
};

// ============================================================
// Baca
// ============================================================

const findOrFail = async (id, client = prisma) => {
  const row = await client.cashAdvance.findUnique({ where: { id }, include: DETAIL_INCLUDE });
  if (!row) throw httpError(`Kasbon dengan ID ${id} tidak ditemukan`, 404);
  return row;
};

const list = async ({ page = 1, limit = 20, status, borrowerType, employeeId, projectWorkerId, outstanding, search }) => {
  const term = search?.trim();
  const where = {
    ...(status && { status }),
    ...(borrowerType === 'employee' && { employeeId: { not: null } }),
    ...(borrowerType === 'worker' && { projectWorkerId: { not: null } }),
    ...(employeeId && { employeeId }),
    ...(projectWorkerId && { projectWorkerId }),
    ...(outstanding !== undefined && { status: 'approved' }),
    ...(term && { OR: [
      { advanceCode: { contains: term, mode: 'insensitive' } },
      { employee: { fullName: { contains: term, mode: 'insensitive' } } },
      { employee: { employeeCode: { contains: term, mode: 'insensitive' } } },
      { projectWorker: { fullName: { contains: term, mode: 'insensitive' } } },
      { projectWorker: { workerCode: { contains: term, mode: 'insensitive' } } },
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
    deductions: [
      ...row.payrollDeductions.map((c) => {
        const p = c.payrollItem.payroll;
        return {
          sourceType: 'payroll', payrollId: p.id, payrollCode: p.payrollCode,
          period: `${p.payrollYear}-${String(p.payrollMonth).padStart(2, '0')}`, payrollStatus: p.status,
          isPaid: p.status === 'paid', amount: toNumber(c.amount),
        };
      }),
      ...row.claimDeductions.map((dd) => ({
        sourceType: 'labor_wage_claim', claimId: dd.claim.id, claimCode: dd.claim.claimCode,
        period: `${toDateOnly(dd.claim.periodStart)} s/d ${toDateOnly(dd.claim.periodEnd)}`, claimStatus: dd.claim.status,
        isPaid: dd.claim.paymentProofs.length > 0, amount: toNumber(dd.amount),
      })),
    ],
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

/** Peminjam ada & sah: karyawan belum keluar; pekerja ada (bertugas dicek plafon). */
const assertBorrower = async (tx, b) => {
  if (b.kind === 'employee') {
    const employee = await tx.employee.findUnique({ where: { id: b.id }, select: { fullName: true, endDate: true } });
    if (!employee) throw httpError(`Karyawan dengan ID ${b.id} tidak ditemukan`, 404);
    if (employee.endDate && employee.endDate < todayDate()) throw httpError(`${employee.fullName} sudah keluar — kasbon hanya untuk karyawan aktif`, 409);
    return;
  }
  const worker = await tx.projectWorker.findUnique({ where: { id: b.id }, select: { id: true } });
  if (!worker) throw httpError(`Pekerja dengan ID ${b.id} tidak ditemukan`, 404);
};

const create = async ({ employeeId, projectWorkerId, amount, reason }, userId) => {
  if (Boolean(employeeId) === Boolean(projectWorkerId)) throw httpError('Isi tepat satu peminjam: employeeId (karyawan tetap) atau projectWorkerId (pekerja harian)', 400);
  const b = employeeId ? { kind: 'employee', id: employeeId } : { kind: 'worker', id: projectWorkerId };
  const value = round2(amount);
  const id = await prisma.$transaction(async (tx) => {
    await assertBorrower(tx, b);
    await lockBorrower(tx, b);
    await assertWithinLimit(tx, b, value, { includeSubmitted: true });
    const advanceCode = await nextDocumentNumber(tx, DOC_TYPE, { pad: DOC_PAD });
    const row = await tx.cashAdvance.create({ data: { advanceCode, ...borrowerWhere(b), amount: value, reason: reason.trim(), requestedBy: userId } });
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
  const b = borrowerOf(head);

  await fileService.withUploadedFiles(uploads, { prefix: FILE_PREFIX, userId: user.id }, async (tx, files) => {
    await lockBorrower(tx, b); // urutan kunci sama dengan create & payroll
    const row = await lockInStatus(tx, id, ['submitted'], 'persetujuan');
    await assertWithinLimit(tx, b, toNumber(row.amount), { includeSubmitted: false, excludeId: id });
    await claimTransition(tx.cashAdvance, { id, status: 'submitted' }, {
      status: 'approved', financeReviewedBy: user.id, financeReviewedAt: new Date(), financeNotes: payload.notes?.trim() || null,
      disbursementDate, paymentMethod: payload.paymentMethod || null, paymentReference: payload.paymentReference?.trim() || null,
    });
    await tx.cashAdvanceFile.createMany({ data: files.map((f) => ({ cashAdvanceId: id, fileId: f.id })) });
    const amount = toNumber(row.amount);
    await postJournal(tx, {
      sourceType: 'cash_advance', sourceId: id,
      journalDate: disbursementDate,
      description: `Kasbon ${row.advanceCode} — ${borrowerName(head)}${b.kind === 'worker' ? ' (pekerja harian)' : ''}`,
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
 * dipotong di payroll aktif (draft/finalized/paid) atau klaim upah aktif. Batalkan dulu sumbernya.
 */
const voidAdvance = async (id, { reason }, user) => {
  const head = await findOrFail(id);
  await prisma.$transaction(async (tx) => {
    // Karyawan: kunci karyawan dulu — urutan sama dengan payroll yang menyusun potongan.
    // Pekerja: cukup kunci baris kasbon — klaim upah mengunci baris yang sama.
    if (head.employeeId) await lockEmployeeAdvances(tx, head.employeeId);
    const row = await lockInStatus(tx, id, ['approved'], 'void');
    const inPayroll = await tx.payrollItemComponent.findFirst({
      where: { cashAdvanceId: id, payrollItem: { payroll: { status: { in: RESERVING_PAYROLL_STATUSES } } } },
      select: { payrollItem: { select: { payroll: { select: { payrollCode: true, status: true } } } } },
    });
    if (inPayroll) {
      const p = inPayroll.payrollItem.payroll;
      throw httpError(`Kasbon ${row.advanceCode} sudah dipotong di payroll ${p.payrollCode} (${p.status}) — batalkan/void payroll itu dulu`, 409);
    }
    const inClaim = await tx.fieldLaborWageClaimDeduction.findFirst({
      where: { cashAdvanceId: id, claim: { status: { in: RESERVING_CLAIM_STATUSES } } },
      select: { claim: { select: { claimCode: true, status: true } } },
    });
    if (inClaim) {
      throw httpError(`Kasbon ${row.advanceCode} sudah dipotong di klaim upah ${inClaim.claim.claimCode} (${inClaim.claim.status}) — klaim itu harus ditolak/dibatalkan dulu`, 409);
    }
    await claimTransition(tx.cashAdvance, { id, status: 'approved' }, { status: 'voided', voidedBy: user.id, voidedAt: new Date(), voidReason: reason.trim() });
    await reverseJournal(tx, { sourceType: 'cash_advance', sourceId: id, reason: reason.trim(), userId: user.id });
  });
  return getById(id, user.permissions);
};

module.exports = {
  list, getById, create, cancel, approve, reject, voidAdvance,
  deductionsOf, lockEmployeeAdvances, snapshotClaimDeductions, RESERVING_PAYROLL_STATUSES, MAX_PROOFS,
};
