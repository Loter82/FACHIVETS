-- Денормалізовані факти продажів: одна вузька таблиця на документ + одна на позицію.
-- Класифікація (продаж/повернення, дедуп чек↔накладна) та собівартість рахуються
-- ОДИН раз при перебудові після синку, а не в кожному запиті дашборду/клієнтів.
CREATE TABLE "sales_facts" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "docExternalId" BIGINT NOT NULL,
    "partnerExternalId" INTEGER,
    "storeId" INTEGER,
    "dateTime" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "docSum" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cogs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "itemsQty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT "sales_facts_pkey" PRIMARY KEY ("tenantId","dataSourceId","docExternalId")
);
CREATE INDEX "sales_facts_tenantId_dataSourceId_dateTime_idx"
  ON "sales_facts"("tenantId", "dataSourceId", "dateTime");
CREATE INDEX "sales_facts_tenantId_dataSourceId_partnerExternalId_dateTime_idx"
  ON "sales_facts"("tenantId", "dataSourceId", "partnerExternalId", "dateTime");

CREATE TABLE "sales_item_facts" (
    "tenantId" TEXT NOT NULL,
    "dataSourceId" TEXT NOT NULL,
    "itemExternalId" BIGINT NOT NULL,
    "docExternalId" BIGINT NOT NULL,
    "partnerExternalId" INTEGER,
    "dateTime" TIMESTAMP(3) NOT NULL,
    "goodExternalId" BIGINT NOT NULL,
    "qtty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cogs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT "sales_item_facts_pkey" PRIMARY KEY ("tenantId","dataSourceId","itemExternalId")
);
CREATE INDEX "sales_item_facts_tenantId_dataSourceId_dateTime_idx"
  ON "sales_item_facts"("tenantId", "dataSourceId", "dateTime");
CREATE INDEX "sales_item_facts_tenantId_dataSourceId_partnerExternalId_dateTime_idx"
  ON "sales_item_facts"("tenantId", "dataSourceId", "partnerExternalId", "dateTime");
