-- DROP kolom & nilai enum TERTUNDA (sudah keluar dari schema & kode sebelumnya):
-- - equipment_pool_items.requested_quantity/approved_quantity + nilai enum pending/rejected
--   (keputusan kuantitas hidup di equipment_request_items; pool item lahir `available`)
-- - maintenance_records.performed_by (menunggu FE hapus isian — backlog-fe E8)
-- - equipment_maintenance_settings.threshold_value, maintenance_aspects.default_threshold_value
--   (ambang per jenis alat sejak 16 Okt 2026)
-- - external_supply_projects.field_pic_id (PIC dibuang 16 Okt 2026)
-- Dicek 21 Des 2026 di DB bersama: tidak ada pool item pending/rejected, tidak ada VIEW/CHECK
-- yang bergantung pada kolom ini, enum hanya dipakai equipment_pool_items.status.
-- Data yang hilang (dummy): 10 isian performed_by, kuantitas di 4 pool item.

-- AlterEnum
BEGIN;
CREATE TYPE "equipment_pool_item_status_new" AS ENUM ('available', 'assigned', 'completed', 'cancelled');
ALTER TABLE "public"."equipment_pool_items" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "equipment_pool_items" ALTER COLUMN "status" TYPE "equipment_pool_item_status_new" USING ("status"::text::"equipment_pool_item_status_new");
ALTER TYPE "equipment_pool_item_status" RENAME TO "equipment_pool_item_status_old";
ALTER TYPE "equipment_pool_item_status_new" RENAME TO "equipment_pool_item_status";
DROP TYPE "public"."equipment_pool_item_status_old";
ALTER TABLE "equipment_pool_items" ALTER COLUMN "status" SET DEFAULT 'available';
COMMIT;
-- DropForeignKey
ALTER TABLE "external_supply_projects" DROP CONSTRAINT "external_supply_projects_field_pic_id_fkey";
-- AlterTable
ALTER TABLE "equipment_maintenance_settings" DROP COLUMN "threshold_value";
-- AlterTable
ALTER TABLE "equipment_pool_items" DROP COLUMN "approved_quantity",
DROP COLUMN "requested_quantity",
ALTER COLUMN "status" SET DEFAULT 'available';
-- AlterTable
ALTER TABLE "external_supply_projects" DROP COLUMN "field_pic_id";
-- AlterTable
ALTER TABLE "maintenance_aspects" DROP COLUMN "default_threshold_value";
-- AlterTable
ALTER TABLE "maintenance_records" DROP COLUMN "performed_by";
