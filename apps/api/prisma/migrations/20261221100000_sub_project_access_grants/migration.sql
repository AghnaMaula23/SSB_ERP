-- Akses tahapan Admin (menggantikan project_change_requests, yang tabelnya dipertahankan
-- sampai FE pindah). Lihat docs/keputusan-desain-approval-lapangan.md.

-- CreateEnum
CREATE TYPE "stage_access_status" AS ENUM ('requested', 'approved', 'rejected', 'cancelled', 'revoked');
-- CreateTable
CREATE TABLE "sub_project_access_grants" (
    "id" SERIAL NOT NULL,
    "sub_project_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" "stage_access_status" NOT NULL DEFAULT 'requested',
    "request_notes" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" INTEGER,
    "decided_at" TIMESTAMP(3),
    "decision_notes" TEXT,
    "revoked_by" INTEGER,
    "revoked_at" TIMESTAMP(3),
    "revoke_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sub_project_access_grants_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "sub_project_access_grants_user_id_status_idx" ON "sub_project_access_grants"("user_id", "status");
-- CreateIndex
CREATE INDEX "sub_project_access_grants_sub_project_id_status_idx" ON "sub_project_access_grants"("sub_project_id", "status");
-- AddForeignKey
ALTER TABLE "sub_project_access_grants" ADD CONSTRAINT "sub_project_access_grants_sub_project_id_fkey" FOREIGN KEY ("sub_project_id") REFERENCES "sub_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "sub_project_access_grants" ADD CONSTRAINT "sub_project_access_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "sub_project_access_grants" ADD CONSTRAINT "sub_project_access_grants_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "sub_project_access_grants" ADD CONSTRAINT "sub_project_access_grants_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Satu pengajuan/akses hidup per (tahapan, user)
CREATE UNIQUE INDEX "sub_project_access_grants_live_key" ON "sub_project_access_grants"("sub_project_id", "user_id")
  WHERE "status" IN ('requested', 'approved');

-- Keputusan selalu lengkap; tolak wajib beralasan
ALTER TABLE "sub_project_access_grants" ADD CONSTRAINT "sub_project_access_grants_decision_check" CHECK (
  ("status" IN ('requested', 'cancelled') AND "decided_by" IS NULL AND "decided_at" IS NULL)
  OR ("status" IN ('approved', 'rejected', 'revoked') AND "decided_by" IS NOT NULL AND "decided_at" IS NOT NULL));
ALTER TABLE "sub_project_access_grants" ADD CONSTRAINT "sub_project_access_grants_reject_reason_check" CHECK (
  "status" <> 'rejected' OR length(btrim(coalesce("decision_notes", ''))) > 0);

-- Pencabutan lengkap & beralasan, hanya pada status revoked
ALTER TABLE "sub_project_access_grants" ADD CONSTRAINT "sub_project_access_grants_revoke_check" CHECK (
  ("status" = 'revoked' AND "revoked_by" IS NOT NULL AND "revoked_at" IS NOT NULL
     AND length(btrim(coalesce("revoke_reason", ''))) > 0)
  OR ("status" <> 'revoked' AND "revoked_by" IS NULL AND "revoked_at" IS NULL AND "revoke_reason" IS NULL));

ALTER TABLE "sub_project_access_grants" ENABLE ROW LEVEL SECURITY;
