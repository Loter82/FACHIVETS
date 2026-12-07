-- CreateTable
CREATE TABLE "item_avg_costs" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "itemExternalId" BIGINT NOT NULL,
    "docExternalId" BIGINT NOT NULL,
    "goodExternalId" BIGINT NOT NULL,
    "qtty" DOUBLE PRECISION NOT NULL,
    "cogs" DOUBLE PRECISION NOT NULL,
    "estimated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "item_avg_costs_pkey" PRIMARY KEY ("tenantId","dataSourceId","itemExternalId")
);

-- CreateIndex
CREATE INDEX "item_avg_costs_tenantId_dataSourceId_goodExternalId_idx" ON "item_avg_costs"("tenantId", "dataSourceId", "goodExternalId");

