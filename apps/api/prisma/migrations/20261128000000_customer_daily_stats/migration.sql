-- Попередньо пораховані денні агрегати по клієнтах (продажі / повернення / COGS).
-- Список клієнтів читає з цієї таблиці замість агрегації всіх документів на кожен запит.
-- Перебудовується після синку документів/товарів (CustomerStatsService.rebuild).
CREATE TABLE "customer_daily_stats" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "partnerExternalId" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "ordersCount" INTEGER NOT NULL DEFAULT 0,
    "salesSum" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "returnsSum" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cogs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "firstSaleAt" TIMESTAMP(3),
    "lastSaleAt" TIMESTAMP(3),

    CONSTRAINT "customer_daily_stats_pkey" PRIMARY KEY ("tenantId","dataSourceId","partnerExternalId","day")
);

CREATE INDEX "customer_daily_stats_tenantId_dataSourceId_day_idx"
  ON "customer_daily_stats"("tenantId", "dataSourceId", "day");
