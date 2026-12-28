-- AlterEnum
ALTER TYPE "SyncEntity" ADD VALUE 'SETTLEMENTS';

-- CreateTable
CREATE TABLE "mirror_settlements" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "externalId" BIGINT NOT NULL,
    "contractId" INTEGER,
    "transactId" BIGINT NOT NULL,
    "partnerId" INTEGER NOT NULL,
    "docId" BIGINT NOT NULL,
    "sign" INTEGER NOT NULL,
    "sum" DOUBLE PRECISION NOT NULL,
    "dateTime" TIMESTAMP(3) NOT NULL,
    "operType" INTEGER NOT NULL,
    "storeId" INTEGER,
    "entId" INTEGER,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mirror_settlements_pkey" PRIMARY KEY ("tenantId","dataSourceId","externalId")
);

-- CreateTable
CREATE TABLE "customer_balances" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "partnerId" INTEGER NOT NULL,
    "balance" DOUBLE PRECISION NOT NULL,
    "lastPaymentAt" TIMESTAMP(3),
    "lastPaymentSum" DOUBLE PRECISION,
    "lastPurchaseAt" TIMESTAMP(3),
    "purchasesCount" INTEGER NOT NULL DEFAULT 0,
    "paymentsCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_balances_pkey" PRIMARY KEY ("tenantId","dataSourceId","partnerId")
);

-- CreateIndex
CREATE INDEX "mirror_settlements_tenantId_dataSourceId_docId_idx" ON "mirror_settlements"("tenantId", "dataSourceId", "docId");

-- CreateIndex
CREATE INDEX "mirror_settlements_tenantId_dataSourceId_partnerId_dateTime_idx" ON "mirror_settlements"("tenantId", "dataSourceId", "partnerId", "dateTime");

-- CreateIndex
CREATE INDEX "customer_balances_tenantId_dataSourceId_balance_idx" ON "customer_balances"("tenantId", "dataSourceId", "balance");

