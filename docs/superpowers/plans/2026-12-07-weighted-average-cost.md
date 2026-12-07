# Середньозважена собівартість: паралельний розрахунок Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Порахувати ковзну середню собівартість для кожного рядка продажу та повернення і показати в картці товару нову маржу поруч зі старою.

**Architecture:** Чиста функція рахує один товар за впорядкованим списком рухів. Окремий сервіс після перебудови `sales_facts` читає рухи порціями товарів і пише результат у нову таблицю `item_avg_costs`. Стара собівартість та інші екрани не змінюються.

**Tech Stack:** NestJS 10, Prisma 5, PostgreSQL, Jest + ts-jest, React 18.

**Spec:** `docs/superpowers/specs/2026-12-07-weighted-average-cost-design.md` (етап 2; етапи 3–4 поза цим планом)

## Global Constraints

- Ковзна середня по товару, спільна для всіх складів, порядок за датою документа, лише `state = 0`.
- Прихід (1): ціна = сума / кількість. Продаж: рядки документів із `sales_facts`, `kind <> 'RETURN'`. Повернення клієнта: `kind = 'RETURN'`, повертається за поточною середньою. Типи 6 і 12: видаток. Решта типів ігнорується.
- Залишок ≤ 0 у момент приходу: середня = ціна приходу. Прихід із сумою 0 додає залишок, середню не чіпає.
- Середньої ще немає: ціна першого приходу товару; приходів немає: `mirror_goods.priceIn`. Обидва випадки — `estimated = true`.
- `sales_facts`, `sales_item_facts`, дашборд, клієнти — без змін. Нова таблиця, без зміни наявних колонок. Жодних нових залежностей.
- Кожен запит фільтрує `tenantId` + `dataSourceId` (у базі є старі копії даних).
- Локально `pnpm`-скрипти не працюють: запускати бінарники з кореневого `node_modules`. До віддаленої бази не підключатися. Гілка `feat/avg-cost`; push лише з дозволу власника.

## Review Focus

- Мінусовий залишок перед приходом: середня не стає від'ємною чи гігантською (Task 1).
- Документи з однаковим часом: прихід обробляється раніше за видаток (Task 1).
- Збій чи довга перебудова середньої не ламає дашборд і `sales_facts` (Task 2: окрема транзакція, помилка лише в лог).
- Розрахунок ще не виконаний або неповний: картка показує «рахується», а не завищену маржу (Task 3).
- Повторна синхронізація під час розрахунку: другий запуск не йде паралельно (Task 2).

---

### Task 1: Розрахунок по одному товару

**Files:**
- Create: `apps/api/src/modules/shared/average-cost.ts`
- Test: `apps/api/src/modules/shared/average-cost.spec.ts`

**Interfaces — Produces:**

```ts
export type MoveKind = 'ARRIVAL' | 'SALE' | 'CUSTOMER_RETURN' | 'OUT';
export interface StockMove {
  itemId: bigint; docId: bigint; dateTime: Date;
  kind: MoveKind; qtty: number; sum: number;
}
export interface CostedLine { itemId: bigint; docId: bigint; qtty: number; cogs: number; estimated: boolean }
/** Повертає рядки лише для SALE та CUSTOMER_RETURN; qtty і cogs додатні. */
export function averageCost(moves: StockMove[], fallbackPrice: number): CostedLine[];
```

Порядок усередині функції: `dateTime`, потім прихід і повернення клієнта раніше за продаж і `OUT`, потім `itemId`. Кількість `ARRIVAL`, `CUSTOMER_RETURN`, `OUT` береться за модулем; `SALE` — як є.

- [ ] **Step 1:** `git checkout -b feat/avg-cost`
- [ ] **Step 2: Тести**

```ts
let id = 0n;
const mv = (day: string, kind: MoveKind, qtty: number, sum = 0): StockMove => ({
  itemId: ++id, docId: id, dateTime: new Date(`${day}T10:00:00Z`), kind, qtty, sum,
});
const cogs = (m: StockMove[], fallback = 0) => averageCost(m, fallback).map((l) => [l.cogs, l.estimated]);

it('середня змінюється лише приходом', () => {
  expect(cogs([
    mv('2026-01-01', 'ARRIVAL', 100, 16000),
    mv('2026-01-02', 'SALE', 10),
    mv('2026-01-03', 'ARRIVAL', 90, 16200),   // (90×160 + 16200) / 180 = 170
    mv('2026-01-04', 'SALE', 10),
  ])).toEqual([[1600, false], [1700, false]]);
});
it('мінусовий залишок перед приходом: середня = ціна приходу', () => {
  expect(cogs([
    mv('2026-01-01', 'ARRIVAL', 10, 1000),
    mv('2026-01-02', 'SALE', 15),
    mv('2026-01-03', 'ARRIVAL', 10, 2000),
    mv('2026-01-04', 'SALE', 1),
  ])).toEqual([[1500, false], [200, false]]);
});
it('продаж до першого приходу — оцінка за першим приходом', () => {
  expect(cogs([mv('2026-01-01', 'SALE', 2), mv('2026-01-05', 'ARRIVAL', 10, 500)], 999))
    .toEqual([[100, true]]);
});
it('без приходів — оцінка за довідником', () => {
  expect(cogs([mv('2026-01-01', 'SALE', 3)], 40)).toEqual([[120, true]]);
});
it('прихід із сумою 0 не чіпає середню', () => {
  expect(cogs([
    mv('2026-01-01', 'ARRIVAL', 10, 1000),
    mv('2026-01-02', 'ARRIVAL', 10, 0),
    mv('2026-01-03', 'SALE', 1),
  ])).toEqual([[100, false]]);
});
it('повернення й видаток рухають залишок за середньою', () => {
  const r = averageCost([
    mv('2026-01-01', 'ARRIVAL', 10, 1000),
    mv('2026-01-02', 'SALE', 10),
    mv('2026-01-03', 'CUSTOMER_RETURN', -2),   // знак у базі не важливий
    mv('2026-01-04', 'OUT', 1),
    mv('2026-01-05', 'ARRIVAL', 1, 300),       // (1×100 + 300) / 2 = 200
    mv('2026-01-06', 'SALE', 1),
  ], 0);
  expect(r.map((l) => [l.qtty, l.cogs])).toEqual([[10, 1000], [2, 200], [1, 200]]);
});
it('при однаковому часі прихід іде першим', () => {
  expect(cogs([mv('2026-01-01', 'SALE', 1), mv('2026-01-01', 'ARRIVAL', 5, 500)])).toEqual([[100, false]]);
});
```

- [ ] **Step 3:** `node node_modules/jest/bin/jest.js -c apps/api/jest.config.js` → FAIL, модуля немає.
- [ ] **Step 4:** Реалізувати `averageCost`.
- [ ] **Step 5:** Та сама команда → PASS.
- [ ] **Step 6:** Commit `feat(api): moving weighted average cost calculation`

---

### Task 2: Таблиця та фонова перебудова

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261207180000_item_avg_costs/migration.sql`
- Create: `apps/api/src/modules/shared/average-cost.service.ts`
- Modify: `apps/api/src/modules/shared/sales-facts.service.ts`, `shared-unipro.module.ts`

**Interfaces:**
- Consumes: `averageCost`, `StockMove` з Task 1.
- Produces:
  - модель `ItemAvgCost { tenantId, dataSourceId, itemExternalId BigInt, docExternalId BigInt, goodExternalId BigInt, qtty Float, cogs Float, estimated Boolean }`, `@@id([tenantId, dataSourceId, itemExternalId])`, `@@index([tenantId, dataSourceId, goodExternalId])`, `@@map("item_avg_costs")`
  - `AverageCostService.rebuild(tenantId: string, dataSourceId: string): Promise<void>` — ніколи не відхиляється, помилку пише в лог.

- [ ] **Step 1:** Додати модель. SQL міграції згенерувати без бази: `prisma migrate diff --from-schema-datamodel <схема з main> --to-schema-datamodel apps/api/prisma/schema.prisma --script`. Expected: лише `CREATE TABLE` та `CREATE INDEX`. Далі `prisma generate`.
- [ ] **Step 2:** Сервіс:
  - список товарів: різні `goodExternalId` із `sales_item_facts` і з позицій документів повернення; порції по 500 товарів;
  - рухи порції: `mirror_document_items` JOIN `mirror_documents` (`state = 0`) LEFT JOIN `sales_facts`, де `docType IN (1, 6, 12)` або є факт; вид руху за Global Constraints; `fallbackPrice` з `mirror_goods.priceIn`;
  - одна транзакція `SET LOCAL statement_timeout = 0`, `timeout: 300_000`: DELETE по джерелу, далі `createMany` порціями по 5000;
  - зведення одночасних викликів як у `SalesFactsService.rebuild` (`inFlight` + `dirty`);
  - лог: кількість рядків, частка `estimated`, мілісекунди.
- [ ] **Step 3:** `SalesFactsService`: після успішного `doRebuild` викликати `AverageCostService.rebuild`; у `backfill` рахувати середню для джерела, де факти є, а `item_avg_costs` порожня.
- [ ] **Step 4:** Typecheck (тимчасовий tsconfig з path на shared-types) і тести → без помилок.
- [ ] **Step 5:** Commit `feat(api): rebuild average item costs after sales facts`

---

### Task 3: Нова маржа в картці товару

**Files:**
- Modify: `packages/shared-types/src/stock.ts`
- Modify: `apps/api/src/modules/stock/application/good-card.ts`, `good-card.spec.ts`, `stock-card.service.ts`
- Modify: `apps/web/src/features/stock/ProductCardModal.tsx`

**Interfaces:**
- Consumes: таблиця `item_avg_costs` з Task 2.
- Produces:
  - `StockCardSummaryDto.marginAvg: number | null`, `estimatedPct: number`
  - `GoodLine.avgCogs: number | null`, `GoodLine.estimatedQtty: number`

Правила: `marginAvg` = сума (`sum − avgCogs`), для повернень зі знаком мінус; `null`, якщо хоча б одна лінія періоду має `avgCogs === null`; без ліній — 0. `estimatedPct` = оціночна кількість продажів / уся кількість продажів періоду × 100, округлено; повернення не враховуються.

- [ ] **Step 1: Тести** (у `line()` типово `avgCogs: 60, estimatedQtty: 0`; наявні очікування `summary` доповнити `marginAvg` та `estimatedPct`)

```ts
it('рахує нову маржу поруч зі старою', () => {
  const r = buildGoodCard([
    line('2026-12-01', { qtty: 3, sum: 300, cogs: 180, avgCogs: 150, estimatedQtty: 1 }),
    line('2026-12-02', { isReturn: true, qtty: 1, sum: 100, cogs: 60, avgCogs: 50 }),
  ], 0, 'year', NOW);
  expect(r.summary).toMatchObject({ margin: 80, marginAvg: 100, estimatedPct: 33 });
});
it('неповний розрахунок → marginAvg null', () => {
  const r = buildGoodCard([line('2026-12-01'), line('2026-12-02', { avgCogs: null })], 0, 'year', NOW);
  expect(r.summary.marginAvg).toBeNull();
});
```

- [ ] **Step 2:** Тести → FAIL.
- [ ] **Step 3:** Реалізувати в `buildGoodCard`; у запиті `lines` приєднати суму `item_avg_costs.cogs` та оціночної `qtty` по документу для цього товару; `avgCogs = null`, якщо не кожна позиція документа має запис.
- [ ] **Step 4:** Картка: плитка «Маржа» отримує підпис «зараз», поряд плитка «Маржа за середньою» з відсотком від виторгу; при `null` — «рахується…»; при `estimatedPct > 0` підказка «N% продажів — оцінка». На телефоні сітка не ламається.
- [ ] **Step 5:** Тести, typecheck api й web, `vite build`, перевірка картки в браузері на вигаданих відповідях → без помилок.
- [ ] **Step 6:** Commit `feat(stock): show weighted average margin on product card`
