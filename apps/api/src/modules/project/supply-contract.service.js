const prisma = require('../../config/database.js');
const { httpError } = require('../../utils/error.js');
const { toNumber } = require('../../utils/shape.js');
const fileService = require('../file/file.service.js');

// ============================================================
// ISI KONTRAK SUPPLY — item material (seperti baris item PO) dan foto surat
// (SPK / PO client / surat kontrak). Header kontrak tetap di project.service;
// berkas ini hanya mengurus dua lampiran itu supaya project.service tidak
// bercabang per tipe di setiap fungsi.
// ============================================================

const LETTER_PREFIX = 'supply-letters';
const MAX_ITEMS = 50;
const MAX_LETTERS = 20;
const FINAL_STATUSES = ['completed', 'cancelled'];

const INCLUDE = {
  items: {
    include: { materialType: { select: { id: true, materialCode: true, materialName: true, unit: true, isActive: true } } },
    orderBy: { id: 'asc' },
  },
  letterFiles: {
    where: { file: { status: 'active' } },
    include: { file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, uploadedAt: true } } },
    orderBy: { id: 'asc' },
  },
};

const shapeItem = (row) => ({
  id: row.id,
  materialTypeId: row.materialTypeId,
  materialType: row.materialType,
  // Satuan milik jenis material (D1) — selalu ikut supaya FE menampilkannya di samping angka
  unit: row.materialType?.unit ?? null,
  targetQuantity: row.targetQuantity === null ? null : toNumber(row.targetQuantity),
  unitPrice: row.unitPrice === null ? null : toNumber(row.unitPrice),
  estimatedValue: row.targetQuantity !== null && row.unitPrice !== null
    ? Math.round(toNumber(row.targetQuantity) * toNumber(row.unitPrice) * 100) / 100
    : null,
  notes: row.notes,
});

/** Tambahan bentuk respons kontrak supply: `items` dan `letters`. */
const shapeExtras = (row) => ({
  ...(row.items && { items: row.items.map(shapeItem) }),
  ...(row.letterFiles && { letters: row.letterFiles.map((l) => ({ ...l.file, fileId: l.file.id })) }),
});

const blankToNull = (value) => (value === undefined || value === null || value === '' ? null : value);

/**
 * Periksa baris item kiriman klien: jenis material ada, tidak dobel. Jenis
 * nonaktif hanya ditolak untuk baris BARU — baris lama yang jenisnya kemudian
 * dinonaktifkan tetap boleh ikut tersimpan ulang apa adanya.
 */
const normalizeItems = async (tx, items, existingTypeIds = new Set()) => {
  if (!Array.isArray(items)) return [];
  if (items.length > MAX_ITEMS) throw httpError(`Maksimal ${MAX_ITEMS} item material per kontrak`, 400);
  const ids = items.map((i) => Number(i.materialTypeId));
  const dup = ids.find((id, index) => ids.indexOf(id) !== index);
  if (dup) throw httpError('Jenis material yang sama tidak boleh muncul dua kali — gabungkan target volumenya di satu baris', 400);

  const types = await tx.materialType.findMany({ where: { id: { in: ids } }, select: { id: true, materialName: true, isActive: true } });
  const byId = new Map(types.map((t) => [t.id, t]));
  for (const id of ids) {
    const type = byId.get(id);
    if (!type) throw httpError(`Jenis material dengan ID ${id} tidak ditemukan`, 404);
    if (!type.isActive && !existingTypeIds.has(id)) throw httpError(`Jenis material "${type.materialName}" nonaktif`, 409);
  }
  return items.map((i) => ({
    materialTypeId: Number(i.materialTypeId),
    targetQuantity: blankToNull(i.targetQuantity) === null ? null : Number(i.targetQuantity),
    unitPrice: blankToNull(i.unitPrice) === null ? null : Number(i.unitPrice),
    notes: blankToNull(typeof i.notes === 'string' ? i.notes.trim() : i.notes),
  }));
};

/**
 * Ganti seluruh item kontrak dengan kiriman klien (form mengirim daftar utuh).
 * Item tidak dirujuk tabel lain, jadi hapus-lalu-tulis aman; baris yang jenisnya
 * sama dipertahankan id-nya lewat update.
 */
const replaceItems = async (tx, projectId, items) => {
  const existing = await tx.externalSupplyProjectItem.findMany({ where: { externalSupplyProjectId: projectId } });
  const rows = await normalizeItems(tx, items, new Set(existing.map((e) => e.materialTypeId)));
  const keep = new Set(rows.map((r) => r.materialTypeId));
  await tx.externalSupplyProjectItem.deleteMany({
    where: { externalSupplyProjectId: projectId, materialTypeId: { notIn: [...keep] } },
  });
  for (const row of rows) {
    await tx.externalSupplyProjectItem.upsert({
      where: { externalSupplyProjectId_materialTypeId: { externalSupplyProjectId: projectId, materialTypeId: row.materialTypeId } },
      create: { externalSupplyProjectId: projectId, ...row },
      update: { targetQuantity: row.targetQuantity, unitPrice: row.unitPrice, notes: row.notes },
    });
  }
};

const findProjectOrFail = async (id) => {
  const project = await prisma.externalSupplyProject.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!project) throw httpError('External supply project tidak ditemukan', 404);
  if (FINAL_STATUSES.includes(project.status)) {
    throw httpError(`Kontrak supply berstatus "${project.status}" dan tidak bisa diubah lagi`, 409);
  }
  return project;
};

/** Unggah 1..n foto/scan surat ke kontrak supply. Balikan: daftar surat terkini. */
const countLetters = (client, projectId) => client.externalSupplyProjectFile.count({
  where: { externalSupplyProjectId: projectId, file: { status: 'active' } },
});

const assertLetterRoom = (count, adding) => {
  if (count + adding > MAX_LETTERS) throw httpError(`Maksimal ${MAX_LETTERS} file surat per kontrak (sudah ada ${count})`, 400);
};

const addLetters = async (projectId, uploads, userId) => {
  await findProjectOrFail(projectId);
  // Cek awal: tolak sebelum file diunggah ke storage
  assertLetterRoom(await countLetters(prisma, projectId), uploads.length);

  await fileService.withUploadedFiles(uploads, { prefix: LETTER_PREFIX, userId }, async (tx, files) => {
    // Cek ulang di bawah kunci baris kontrak: dua unggahan bersamaan tidak bisa sama-sama lolos batas
    await tx.$queryRaw`SELECT id FROM external_supply_projects WHERE id = ${projectId} FOR UPDATE`;
    assertLetterRoom(await countLetters(tx, projectId), files.length);
    return tx.externalSupplyProjectFile.createMany({ data: files.map((f) => ({ externalSupplyProjectId: projectId, fileId: f.id })) });
  });
  return listLetters(projectId);
};

/**
 * Lepas satu surat: tautannya dihapus dan file masuk sampah — dibersihkan
 * permanen oleh `files:cleanup` setelah masa simpan sampah lewat.
 */
const removeLetter = async (projectId, fileId, userId) => {
  await findProjectOrFail(projectId);
  const link = await prisma.externalSupplyProjectFile.findUnique({ where: { fileId } });
  if (!link || link.externalSupplyProjectId !== projectId) throw httpError('File surat tidak ditemukan di kontrak ini', 404);
  await prisma.$transaction([
    prisma.externalSupplyProjectFile.delete({ where: { fileId } }),
    prisma.file.update({ where: { id: fileId }, data: { status: 'trashed', trashedBy: userId, trashedAt: new Date() } }),
  ]);
  return listLetters(projectId);
};

const listLetters = async (projectId) => {
  const rows = await prisma.externalSupplyProjectFile.findMany({
    where: { externalSupplyProjectId: projectId, file: { status: 'active' } },
    include: INCLUDE.letterFiles.include,
    orderBy: { id: 'asc' },
  });
  return rows.map((l) => ({ ...l.file, fileId: l.file.id }));
};

module.exports = { INCLUDE, LETTER_PREFIX, MAX_LETTERS, shapeExtras, normalizeItems, replaceItems, addLetters, removeLetter };
