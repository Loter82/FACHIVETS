-- AlterTable
ALTER TABLE "telegram_subscribers"
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "dataSourceId" TEXT,
  ADD COLUMN "partnerExternalId" INTEGER,
  ADD COLUMN "clientSinceAt" TIMESTAMP(3),
  ADD COLUMN "historySentAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "telegram_subscribers_tenantId_partnerExternalId_idx" ON "telegram_subscribers"("tenantId", "partnerExternalId");

-- CreateTable
CREATE TABLE "customer_sale_notifications" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "documentExternalId" BIGINT NOT NULL,
    "chatId" BIGINT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_sale_notifications_pkey" PRIMARY KEY ("tenantId","dataSourceId","documentExternalId","chatId")
);
