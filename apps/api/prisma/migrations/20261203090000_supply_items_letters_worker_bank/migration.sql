-- Item material & foto surat kontrak supply (Admin "Tambah Transaksi" multi item),
-- serta rekening pekerja harian/mandor (acuan transfer upah).

-- CreateTable
CREATE TABLE "external_supply_project_items" (
    "id" SERIAL NOT NULL,
    "external_supply_project_id" INTEGER NOT NULL,
    "material_type_id" INTEGER NOT NULL,
    "target_quantity" DECIMAL(18,3),
    "unit_price" DECIMAL(18,2),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "external_supply_project_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_supply_project_files" (
    "id" SERIAL NOT NULL,
    "external_supply_project_id" INTEGER NOT NULL,
    "file_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_supply_project_files_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "project_workers" ADD COLUMN "bank_name" VARCHAR(100),
ADD COLUMN "account_number" VARCHAR(50),
ADD COLUMN "account_name" VARCHAR(150);

-- CreateIndex
CREATE INDEX "external_supply_project_items_material_type_id_idx" ON "external_supply_project_items"("material_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_supply_project_items_external_supply_project_id_mat_key" ON "external_supply_project_items"("external_supply_project_id", "material_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_supply_project_files_file_id_key" ON "external_supply_project_files"("file_id");

-- CreateIndex
CREATE INDEX "external_supply_project_files_external_supply_project_id_idx" ON "external_supply_project_files"("external_supply_project_id");

-- AddForeignKey
ALTER TABLE "external_supply_project_items" ADD CONSTRAINT "external_supply_project_items_external_supply_project_id_fkey" FOREIGN KEY ("external_supply_project_id") REFERENCES "external_supply_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_supply_project_items" ADD CONSTRAINT "external_supply_project_items_material_type_id_fkey" FOREIGN KEY ("material_type_id") REFERENCES "material_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_supply_project_files" ADD CONSTRAINT "external_supply_project_files_external_supply_project_id_fkey" FOREIGN KEY ("external_supply_project_id") REFERENCES "external_supply_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_supply_project_files" ADD CONSTRAINT "external_supply_project_files_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ------------------------------------------------------------
-- Constraint yang tidak bisa dinyatakan Prisma
-- ------------------------------------------------------------
ALTER TABLE "external_supply_project_items" ADD CONSTRAINT "external_supply_project_items_target_check"
  CHECK ("target_quantity" IS NULL OR "target_quantity" > 0);
ALTER TABLE "external_supply_project_items" ADD CONSTRAINT "external_supply_project_items_price_check"
  CHECK ("unit_price" IS NULL OR "unit_price" >= 0);

-- RLS: tabel baru tertutup bagi REST API Supabase; backend = pemilik tabel
ALTER TABLE "external_supply_project_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "external_supply_project_files" ENABLE ROW LEVEL SECURITY;
