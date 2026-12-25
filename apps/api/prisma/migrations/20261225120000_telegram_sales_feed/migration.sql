-- CreateTable
CREATE TABLE "telegram_subscribers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "chatId" BIGINT NOT NULL,
    "username" TEXT,
    "firstName" TEXT,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telegram_subscribers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_notifications" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "documentExternalId" BIGINT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_notifications_pkey" PRIMARY KEY ("tenantId","dataSourceId","documentExternalId")
);

-- CreateTable
CREATE TABLE "telegram_feed_state" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "baselineAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telegram_feed_state_pkey" PRIMARY KEY ("tenantId","dataSourceId")
);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_subscribers_tenantId_chatId_key" ON "telegram_subscribers"("tenantId", "chatId");
