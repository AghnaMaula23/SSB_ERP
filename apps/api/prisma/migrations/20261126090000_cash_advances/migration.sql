-- Kasbon karyawan tetap (26 Nov 2026, plan Finance F30–F35): Admin ajukan, Finance setujui = cair
-- (jurnal Dr 1-1300 Piutang Karyawan / Cr Kas), dipotong lunas dari payroll berikutnya.
-- Tiga DROP tertunda (field_pic_id, threshold_value, default_threshold_value) yang diusulkan
-- `migrate diff` sengaja TIDAK di sini.

-- CreateEnum
CREATE TYPE "cash_advance_status" AS ENUM ('submitted', 'approved', 'rejected', 'cancelled', 'voided');

-- AlterEnum (dipakai jurnal di transaksi lain, bukan di migrasi ini)
ALTER TYPE "journal_source_type" ADD VALUE 'cash_advance';

-- AlterTable
ALTER TABLE "payroll_item_components" ADD COLUMN     "cash_advance_id" INTEGER;
-- CreateTable
CREATE TABLE "cash_advances" (
    "id" SERIAL NOT NULL,
    "advance_code" VARCHAR(50) NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "cash_advance_status" NOT NULL DEFAULT 'submitted',
    "requested_by" INTEGER NOT NULL,
    "finance_reviewed_by" INTEGER,
    "finance_reviewed_at" TIMESTAMP(3),
    "finance_notes" TEXT,
    "disbursement_date" DATE,
    "payment_method" "income_payment_method",
    "payment_reference" VARCHAR(100),
    "cancelled_by" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "voided_by" INTEGER,
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_advance_files" (
    "id" SERIAL NOT NULL,
    "cash_advance_id" INTEGER NOT NULL,
    "file_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_advance_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cash_advances_advance_code_key" ON "cash_advances"("advance_code");

-- CreateIndex
CREATE INDEX "cash_advances_employee_id_status_idx" ON "cash_advances"("employee_id", "status");

-- CreateIndex
CREATE INDEX "cash_advances_status_idx" ON "cash_advances"("status");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_files_file_id_key" ON "cash_advance_files"("file_id");

-- CreateIndex
CREATE INDEX "cash_advance_files_cash_advance_id_idx" ON "cash_advance_files"("cash_advance_id");

-- AddForeignKey
ALTER TABLE "payroll_item_components" ADD CONSTRAINT "payroll_item_components_cash_advance_id_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_finance_reviewed_by_fkey" FOREIGN KEY ("finance_reviewed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_files" ADD CONSTRAINT "cash_advance_files_cash_advance_id_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_files" ADD CONSTRAINT "cash_advance_files_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ===== Aturan yang tidak bisa dinyatakan Prisma =====

ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_amount_check" CHECK ("amount" > 0);
-- Sudah cair (approved/voided) wajib bertanggal cair; yang belum cair tidak boleh punya tanggal cair
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_check"
  CHECK (("status" IN ('approved', 'voided')) = ("disbursement_date" IS NOT NULL));

-- Potongan kasbon selalu deduction dan bukan Gaji Pokok; satu kasbon sekali per item payroll
ALTER TABLE "payroll_item_components" ADD CONSTRAINT "payroll_item_components_cash_advance_check"
  CHECK ("cash_advance_id" IS NULL OR ("component_type" = 'deduction' AND NOT "is_system"));
CREATE UNIQUE INDEX "payroll_item_components_cash_advance_key" ON "payroll_item_components"("payroll_item_id", "cash_advance_id")
  WHERE "cash_advance_id" IS NOT NULL;
CREATE INDEX "payroll_item_components_cash_advance_id_idx" ON "payroll_item_components"("cash_advance_id");

-- ===== Approval Center: tambah blok kasbon =====

CREATE OR REPLACE VIEW "approval_queue" WITH (security_invoker = true) AS

-- Purchase request Divisi Alat — tahap admin
SELECT
  'purchase_request'::text                      AS source_type,
  pr.id                                         AS source_id,
  'admin'::text                                 AS stage,
  pr.request_code::text                         AS reference_code,
  'Divisi Alat'::text                           AS context,
  CASE pr.order_category
    WHEN 'repair' THEN 'Perbaikan'
    WHEN 'maintenance' THEN 'Perawatan'
    ELSE 'Stok gudang' END                      AS summary,
  pr.total_estimated_amount                     AS amount,
  pr.requested_by                               AS requested_by,
  NULL::int                                     AS forwarded_by,
  pr.created_at                                 AS submitted_at,
  '/api/equipment/purchase-requests/' || pr.id  AS detail_path
FROM "equipment_purchase_requests" pr
WHERE pr.status = 'submitted'

UNION ALL

-- Purchase request Divisi Alat — tahap finance
SELECT
  'purchase_request', pr.id, 'finance',
  pr.request_code, 'Divisi Alat',
  CASE pr.order_category
    WHEN 'repair' THEN 'Perbaikan'
    WHEN 'maintenance' THEN 'Perawatan'
    ELSE 'Stok gudang' END,
  pr.total_estimated_amount,
  pr.requested_by, pr.admin_validated_by, pr.admin_validated_at,
  '/api/equipment/purchase-requests/' || pr.id
FROM "equipment_purchase_requests" pr
WHERE pr.status = 'waiting_finance_approval'

UNION ALL

-- Request material — tahap admin (kuantitas & rincian biaya) dan finance
SELECT
  'material_request',
  mr.id,
  CASE mr.status WHEN 'submitted' THEN 'admin' ELSE 'finance' END,
  mr.request_code,
  COALESCE(
    cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
    esp.supply_project_code || ' ' || esp.supply_project_name),
  (SELECT count(*) FROM "material_request_items" i WHERE i.material_request_id = mr.id) || ' material',
  -- Biaya baru lengkap setelah Admin meneruskan; di tahap admin angkanya masih disusun
  CASE mr.status WHEN 'submitted' THEN NULL
    ELSE (SELECT COALESCE(sum(c.amount), 0) FROM "material_request_costs" c WHERE c.material_request_id = mr.id) END,
  mr.requested_by,
  CASE mr.status WHEN 'submitted' THEN NULL ELSE mr.admin_reviewed_by END,
  CASE mr.status WHEN 'submitted' THEN mr.created_at ELSE mr.admin_reviewed_at END,
  '/api/request-material/' || mr.id
FROM "material_requests" mr
LEFT JOIN "sub_projects" sp ON sp.id = mr.sub_project_id
LEFT JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
LEFT JOIN "external_supply_projects" esp ON esp.id = mr.external_supply_project_id
WHERE mr.status IN ('submitted', 'waiting_finance_approval')

UNION ALL

-- Request alat internal — review admin. External rental dibuat Admin sendiri dan
-- langsung ke Divisi Alat; keputusan Divisi Alat tidak masuk Approval Center.
SELECT
  'equipment_request', er.id, 'admin',
  er.request_code,
  cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
  (SELECT COALESCE(sum(i.requested_quantity), 0) FROM "equipment_request_items" i WHERE i.equipment_request_id = er.id) || ' unit',
  NULL::numeric,
  er.requested_by, NULL::int, er.created_at,
  '/api/request-alat/' || er.id
FROM "equipment_requests" er
JOIN "sub_projects" sp ON sp.id = er.sub_project_id
JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
WHERE er.status = 'submitted' AND er.request_type = 'internal_project'

UNION ALL

-- Progress harian — validasi admin. updated_at: log bisa kembali ke submitted
-- (diajukan ulang setelah ditolak, atau validasinya dicabut).
SELECT
  'progress_log', pl.id, 'admin',
  NULL::text,
  cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
  trim_scale(pl.realized_volume)::text || ' ' || sp.volume_unit || ' · ' || to_char(pl.progress_date, 'DD-MM-YYYY'),
  NULL::numeric,
  pl.created_by, NULL::int, pl.updated_at,
  '/api/projects/sub-projects/' || pl.sub_project_id || '/progress-logs/' || pl.id
FROM "daily_progress_logs" pl
JOIN "sub_projects" sp ON sp.id = pl.sub_project_id
JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
WHERE pl.status = 'submitted'

UNION ALL

-- Pengajuan dana lapangan — validasi admin, lalu keputusan finance. Nominal = perkiraan (L2)
SELECT
  'field_operational_request',
  fr.id,
  CASE fr.status WHEN 'submitted' THEN 'admin' ELSE 'finance' END,
  fr.request_code,
  cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
  (SELECT count(*) FROM "field_operational_request_items" i WHERE i.field_operational_request_id = fr.id) || ' baris biaya',
  (SELECT COALESCE(sum(round(i.quantity * i.estimated_unit_price, 2)), 0)
     FROM "field_operational_request_items" i WHERE i.field_operational_request_id = fr.id),
  fr.requested_by,
  CASE fr.status WHEN 'submitted' THEN NULL ELSE fr.admin_validated_by END,
  CASE fr.status WHEN 'submitted' THEN fr.created_at ELSE fr.admin_validated_at END,
  '/api/field-operational-requests/' || fr.id
FROM "field_operational_requests" fr
JOIN "sub_projects" sp ON sp.id = fr.sub_project_id
JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
WHERE fr.status IN ('submitted', 'waiting_finance_approval')

UNION ALL

-- Laporan realisasi lapangan — validasi finance. Ringkasan menandai laporan mendesak
-- (tanpa pengajuan) supaya Finance melihatnya sebelum membuka detail (L1)
SELECT
  'field_expense_report', er.id, 'finance',
  er.report_code,
  cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
  CASE WHEN er.field_operational_request_id IS NULL THEN 'Mendesak · tanpa pengajuan'
    ELSE 'Realisasi ' || fr.request_code END
    || ' · ' || (SELECT count(*) FROM "field_expense_report_items" i WHERE i.field_expense_report_id = er.id) || ' baris',
  (SELECT COALESCE(sum(round(i.quantity * i.unit_price, 2)), 0)
     FROM "field_expense_report_items" i WHERE i.field_expense_report_id = er.id),
  er.submitted_by, NULL::int, er.created_at,
  '/api/field-expense-reports/' || er.id
FROM "field_expense_reports" er
JOIN "sub_projects" sp ON sp.id = er.sub_project_id
JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
LEFT JOIN "field_operational_requests" fr ON fr.id = er.field_operational_request_id
WHERE er.status = 'submitted'

UNION ALL

-- Klaim upah pekerja — admin (submitted) lalu finance (waiting_finance_approval).
-- amount = SUM(upah + lembur) tanpa pengali (P2), sama dengan labor-wage-claim.service
SELECT
  'labor_wage_claim',
  wc.id,
  CASE wc.status WHEN 'submitted' THEN 'admin' ELSE 'finance' END,
  wc.claim_code,
  cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
  'Periode ' || to_char(wc.period_start, 'DD-MM-YYYY') || ' s/d ' || to_char(wc.period_end, 'DD-MM-YYYY')
    || ' · ' || (SELECT count(DISTINCT i.project_worker_id) FROM "field_labor_wage_claim_items" i WHERE i.field_labor_wage_claim_id = wc.id) || ' orang'
    || ' · ' || (SELECT count(*) FROM "field_labor_wage_claim_items" i WHERE i.field_labor_wage_claim_id = wc.id) || ' hari-orang',
  (SELECT COALESCE(sum(i.daily_wage + i.overtime_amount), 0)
     FROM "field_labor_wage_claim_items" i WHERE i.field_labor_wage_claim_id = wc.id),
  wc.requested_by,
  CASE wc.status WHEN 'submitted' THEN NULL ELSE wc.admin_validated_by END,
  CASE wc.status WHEN 'submitted' THEN wc.created_at ELSE wc.admin_validated_at END,
  '/api/labor-wage-claims/' || wc.id
FROM "field_labor_wage_claims" wc
JOIN "sub_projects" sp ON sp.id = wc.sub_project_id
JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
WHERE wc.status IN ('submitted', 'waiting_finance_approval')

UNION ALL

-- Bukti bayar upah — validasi finance. amount = nominal yang DIBAYAR (boleh beda dari klaim, L8)
SELECT
  'labor_payment_proof', pp.id, 'finance',
  pp.proof_code,
  cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
  'Bayar ' || wc.claim_code || COALESCE(' · diterima ' || pp.receiver_name, '')
    || ' · ' || (SELECT count(*) FROM "field_labor_wage_payment_proof_files" f WHERE f.field_labor_wage_payment_proof_id = pp.id) || ' berkas',
  pp.paid_amount,
  pp.submitted_by, NULL::int, pp.created_at,
  '/api/labor-payment-proofs/' || pp.id
FROM "field_labor_wage_payment_proofs" pp
JOIN "field_labor_wage_claims" wc ON wc.id = pp.field_labor_wage_claim_id
JOIN "sub_projects" sp ON sp.id = wc.sub_project_id
JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
WHERE pp.status = 'submitted'

UNION ALL

-- Income record — verifikasi finance (plan Finance G2, F17). amount = total tagihan, rumus
-- SAMA dengan income-record.service (totalsOf): konstruksi dari snapshot volume, rental/supply
-- dari item × tarif (dibulatkan per baris).
SELECT
  'income_record', ir.id, 'finance',
  ir.income_code,
  COALESCE(
    cp.project_code || ' ' || cp.project_name || ' · ' || initcap(replace(sp.sub_project_type::text, '_', ' ')),
    erp.rental_project_code || ' ' || erp.rental_project_name,
    esp.supply_project_code || ' ' || esp.supply_project_name),
  CASE WHEN ir.sub_project_id IS NOT NULL THEN 'Progress'
       WHEN ir.external_rental_project_id IS NOT NULL THEN 'Sewa alat'
       ELSE 'Supply material' END
    || ' · ' || to_char(ir.period_start, 'DD-MM-YYYY') || ' s/d ' || to_char(ir.period_end, 'DD-MM-YYYY'),
  CASE WHEN ir.sub_project_id IS NOT NULL
    THEN round((ir.progress_volume_to - ir.progress_volume_from) / ir.target_volume_snapshot * ir.contract_value_snapshot, 2)
    ELSE (SELECT COALESCE(sum(round(COALESCE(wl.total_workhour, rc.accepted_quantity) * it.unit_rate, 2)), 0)
            FROM "income_record_items" it
            LEFT JOIN "equipment_workhour_logs" wl ON wl.id = it.equipment_workhour_log_id
            LEFT JOIN "material_receipts" rc ON rc.id = it.material_receipt_id
           WHERE it.income_record_id = ir.id) END,
  ir.created_by, NULL::int, ir.created_at,
  '/api/income-records/' || ir.id
FROM "income_records" ir
LEFT JOIN "sub_projects" sp ON sp.id = ir.sub_project_id
LEFT JOIN "construction_projects" cp ON cp.id = sp.construction_project_id
LEFT JOIN "external_rental_projects" erp ON erp.id = ir.external_rental_project_id
LEFT JOIN "external_supply_projects" esp ON esp.id = ir.external_supply_project_id
WHERE ir.status = 'submitted'

UNION ALL

-- Klaim pendapatan alat — approve finance, tanpa tahap admin (ERD, plan Finance F22).
-- amount = Σ round(jam log × tarif snapshot, 2), sama dengan equipment-income-claim.service.
SELECT
  'equipment_income_claim', c.id, 'finance',
  c.claim_code,
  'Divisi Alat',
  'Periode ' || to_char(c.period_start, 'DD-MM-YYYY') || ' s/d ' || to_char(c.period_end, 'DD-MM-YYYY')
    || ' · ' || (SELECT count(DISTINCT wl.equipment_item_id) FROM "equipment_income_claim_items" i
                   JOIN "equipment_workhour_logs" wl ON wl.id = i.equipment_workhour_log_id
                  WHERE i.equipment_income_claim_id = c.id) || ' unit'
    || ' · ' || (SELECT COALESCE(sum(wl.total_workhour), 0) FROM "equipment_income_claim_items" i
                   JOIN "equipment_workhour_logs" wl ON wl.id = i.equipment_workhour_log_id
                  WHERE i.equipment_income_claim_id = c.id) || ' jam',
  (SELECT COALESCE(sum(round(wl.total_workhour * i.hourly_rate, 2)), 0) FROM "equipment_income_claim_items" i
     JOIN "equipment_workhour_logs" wl ON wl.id = i.equipment_workhour_log_id
    WHERE i.equipment_income_claim_id = c.id),
  c.submitted_by, NULL::int, c.created_at,
  '/api/equipment-income-claims/' || c.id
FROM "equipment_income_claims" c
WHERE c.status = 'submitted'

UNION ALL

-- Kasbon karyawan tetap — approve finance (= pencairan), tanpa tahap admin: Admin pengaju.
SELECT
  'cash_advance', ca.id, 'finance',
  ca.advance_code,
  'Kasbon · ' || e.full_name,
  left(ca.reason, 120),
  ca.amount,
  ca.requested_by, NULL::int, ca.created_at,
  '/api/cash-advances/' || ca.id
FROM "cash_advances" ca
JOIN "employees" e ON e.id = ca.employee_id
WHERE ca.status = 'submitted';

-- Tabel baru WAJIB RLS tanpa policy (REST API publik Supabase), tanpa FORCE
ALTER TABLE "cash_advances" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cash_advance_files" ENABLE ROW LEVEL SECURITY;
