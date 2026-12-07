-- Approval Center Lapangan: perubahan data project oleh Admin (header project,
-- tahapan, pekerja & penugasan, progress, log tenaga kerja, jam kerja alat, stok
-- material) diajukan dulu dan baru dijalankan setelah disetujui Divisi Lapangan.

-- CreateTable
CREATE TABLE "project_change_requests" (
    "id" SERIAL NOT NULL,
    "request_code" VARCHAR(30) NOT NULL,
    "operation" VARCHAR(60) NOT NULL,
    "action_type" VARCHAR(10) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "project_kind" VARCHAR(20),
    "construction_project_id" INTEGER,
    "external_rental_project_id" INTEGER,
    "external_supply_project_id" INTEGER,
    "sub_project_id" INTEGER,
    "title" VARCHAR(255) NOT NULL,
    "context_label" VARCHAR(255),
    "request_params" JSONB NOT NULL,
    "request_body" JSONB NOT NULL,
    "before_data" JSONB,
    "result_data" JSONB,
    "request_notes" TEXT,
    "requested_by" INTEGER NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" INTEGER,
    "decided_at" TIMESTAMP(3),
    "decision_notes" TEXT,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_change_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_change_requests_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled')),
    CONSTRAINT "project_change_requests_action_type_check" CHECK ("action_type" IN ('create', 'update', 'delete')),
    -- Keputusan selalu lengkap: siapa & kapan, kecuali masih menunggu
    CONSTRAINT "project_change_requests_decision_check" CHECK (
      ("status" = 'pending' AND "decided_by" IS NULL AND "decided_at" IS NULL)
      OR ("status" <> 'pending' AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL)),
    -- Penolakan wajib beralasan supaya Admin tahu apa yang harus diperbaiki
    CONSTRAINT "project_change_requests_reject_notes_check" CHECK (
      "status" <> 'rejected' OR length(btrim(coalesce("decision_notes", ''))) > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "project_change_requests_request_code_key" ON "project_change_requests"("request_code");
CREATE INDEX "project_change_requests_status_requested_at_idx" ON "project_change_requests"("status", "requested_at");
CREATE INDEX "project_change_requests_requested_by_idx" ON "project_change_requests"("requested_by");
CREATE INDEX "project_change_requests_construction_project_id_idx" ON "project_change_requests"("construction_project_id");
CREATE INDEX "project_change_requests_sub_project_id_idx" ON "project_change_requests"("sub_project_id");

-- AddForeignKey
ALTER TABLE "project_change_requests" ADD CONSTRAINT "project_change_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_change_requests" ADD CONSTRAINT "project_change_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Supabase membuka schema public lewat REST — RLS wajib (pola semua tabel)
ALTER TABLE "project_change_requests" ENABLE ROW LEVEL SECURITY;

-- Permission (sama dengan seeder; seeder tetap sumber kebenaran untuk database baru).
-- Di database yang sudah berjalan, role-nya langsung dipetakan supaya fitur aktif
-- tanpa menjalankan seed ulang.
INSERT INTO "permissions" ("module", "action", "label") VALUES
  ('project-change', 'read',    'Lihat pengajuan perubahan data project'),
  ('project-change', 'request', 'Ajukan perubahan data project — ditulis setelah disetujui Lapangan (Admin)'),
  ('project-change', 'approve', 'Setujui/tolak pengajuan perubahan data project (Lapangan)')
ON CONFLICT ("module", "action") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."module" = 'project-change'
WHERE (r."code" = 'admin'       AND p."action" IN ('read', 'request'))
   OR (r."code" = 'lapangan'    AND p."action" IN ('read', 'approve'))
   OR (r."code" = 'super_admin' AND p."action" = 'read')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
