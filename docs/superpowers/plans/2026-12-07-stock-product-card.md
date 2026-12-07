# Картка товару Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Клік по товару на `/stock` відкриває вікно з аналізом його продажів: підсумки, графік по місяцях, покупці, окремі продажі.

**Architecture:** Один запит бере всі рядки товару з `mirror_document_items`, з'єднані з `sales_facts` (дублі чек+накладна вже прибрані). Усі підрахунки робить чиста функція в TypeScript, яку покрито тестами. Веб отримує картку одним запитом, посторінковість продажів на клієнті.

**Tech Stack:** NestJS 10, Prisma 5 (`$queryRaw`), Jest + ts-jest, React 18, TanStack Query, daisyUI, Recharts 3, `@unipro-crm/shared-types`.

**Spec:** `docs/superpowers/specs/2026-12-07-stock-product-card-design.md`

## Global Constraints

- Жодних міграцій і змін `schema.prisma`; жодних нових залежностей.
- Періоди: `'90d' | 'year' | 'all'`, за замовчуванням `'year'`.
- Картка рахує по всіх складах.
- «Вистачить на» рахується за останні 90 днів незалежно від періоду.
- Продано, виторг, маржа — з відніманням повернень; повернення також показані окремо, враховуються датою повернення.
- Покупець без клієнта в базі (`partnerExternalId` null, ≤0 або не знайдений) — «Роздріб», без посилання, не входить до кількості покупців.
- Нові маршрути: `@Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')`, фільтр за `tenantId` + `dataSourceId` у кожному запиті.
- Тексти інтерфейсу українською. Робота в гілці `feat/stock-product-card`; push і деплой лише з дозволу власника.

## Review Focus

- Повернення з від'ємними або додатними кількістю/сумою в базі: в обох випадках віднімається (тест у Task 1).
- Товар без жодного продажу: нулі, порожні списки, `daysLeft: null`, без поділу на нуль (Task 1).
- Залишок нульовий чи від'ємний при наявних продажах: `daysLeft: 0`, не від'ємне число (Task 1).
- `Esc` при відкритому документі поверх картки закриває лише документ (перевірка в Task 3).
- Чужий або не продажний `docId` (прихід, списання) у `/stock/documents/:docId`: 404 (перевірка в Task 2).

---

### Task 1: Типи та розрахунок картки

**Files:**
- Modify: `packages/shared-types/src/stock.ts`
- Create: `apps/api/src/modules/stock/application/good-card.ts`
- Create: `apps/api/src/modules/stock/application/good-card.spec.ts`
- Create: `apps/api/jest.config.js` (preset `ts-jest`, `testEnvironment: 'node'`, `rootDir: 'src'`, `moduleNameMapper` для `^@/(.*)$` → `<rootDir>/$1`; тестів у проєкті ще немає)

**Interfaces — Produces:**

```ts
// shared-types
export type StockCardPeriod = '90d' | 'year' | 'all';
export interface StockCardDocRef {   // достатньо для шапки вікна документа
  id: string; docNum: string | null; docTypeLabel: string; dateTime: string;
  docSum: number; storeName: string | null; description: string | null;
}
export interface StockCardSaleDto {
  doc: StockCardDocRef; isReturn: boolean;
  customerId: string | null; customerName: string; // null → 'Роздріб'
  qtty: number; price: number; sum: number;        // для повернень qtty і sum від'ємні
}
export interface StockCardBuyerDto {
  customerId: string | null; customerName: string;
  purchases: number; qtty: number; sum: number; lastPurchaseAt: string | null;
}
export interface StockCardSummaryDto {
  soldQtty: number; revenue: number; margin: number;
  buyersCount: number; returnsQtty: number; returnsSum: number; // повернення додатні
}
export interface StockCardMonthDto { month: string /* YYYY-MM */; qtty: number; revenue: number; }
export interface StockGoodCardDto {
  good: { goodId: number; name: string; code: string | null; groupName: string | null;
          unit: string | null; priceOut: number; totalQtty: number; daysLeft: number | null };
  period: StockCardPeriod;
  summary: StockCardSummaryDto;
  monthly: StockCardMonthDto[];
  buyers: StockCardBuyerDto[];
  sales: StockCardSaleDto[];
}

// good-card.ts
export interface GoodLine {  // один документ × цей товар
  doc: StockCardDocRef; dateTime: Date; isReturn: boolean;
  customerId: string | null; customerName: string | null;
  qtty: number; sum: number; cogs: number;
}
export function buildGoodCard(
  lines: GoodLine[], totalQtty: number, period: StockCardPeriod, now: Date,
): Pick<StockGoodCardDto, 'summary' | 'monthly' | 'buyers' | 'sales'> & { daysLeft: number | null };
```

Правила `buildGoodCard`:
- Для повернень `qtty`, `sum`, `cogs` беруться як `-Math.abs(...)`.
- Початок періоду: `now − 90 діб`, `now − 365 діб`, або без обмеження.
- `price` = `|sum / qtty|`, при `qtty = 0` → 0.
- `purchases` і `lastPurchaseAt` рахують лише продажі. Усі «роздрібні» лінії — один покупець із `customerId: null`.
- `buyers` — за `sum` спадно; `sales` — за датою спадно.
- `monthly` — місяці за UTC від початку періоду (для `all` — від першої лінії) до `now` включно, порожні з нулями; без ліній для `all` — `[]`.
- `daysLeft`: `q90` = чистий продаж за 90 діб. `q90 <= 0` → `null`; інакше `Math.round(Math.max(0, totalQtty) / (q90 / 90))`.

- [ ] **Step 1: Створити гілку** — `git checkout -b feat/stock-product-card`

- [ ] **Step 2: Додати типи, jest-конфіг і тести**

```ts
const NOW = new Date('2026-12-07T12:00:00Z');
const line = (day: string, o: Partial<GoodLine> = {}): GoodLine => ({
  doc: { id: day, docNum: '1', docTypeLabel: 'Чек', dateTime: `${day}T10:00:00.000Z`,
         docSum: 0, storeName: null, description: null },
  dateTime: new Date(`${day}T10:00:00Z`), isReturn: false,
  customerId: 'c1', customerName: 'ТОВ Один', qtty: 1, sum: 100, cogs: 60, ...o,
});

it.each([1, -1])('віднімає повернення незалежно від знаку в базі (%i)', (s) => {
  const r = buildGoodCard([
    line('2026-12-01', { qtty: 5, sum: 500, cogs: 300 }),
    line('2026-12-02', { isReturn: true, qtty: 2 * s, sum: 200 * s, cogs: 120 * s }),
  ], 10, 'year', NOW);
  expect(r.summary).toEqual({ soldQtty: 3, revenue: 300, margin: 120,
    buyersCount: 1, returnsQtty: 2, returnsSum: 200 });
  expect(r.buyers[0]).toMatchObject({ purchases: 1, qtty: 3, sum: 300 });
  expect(r.sales[0]).toMatchObject({ isReturn: true, qtty: -2, sum: -200, price: 100 });
});

it('товар без продажів', () => {
  const r = buildGoodCard([], 10, 'all', NOW);
  expect(r.summary).toEqual({ soldQtty: 0, revenue: 0, margin: 0,
    buyersCount: 0, returnsQtty: 0, returnsSum: 0 });
  expect([r.monthly, r.buyers, r.sales, r.daysLeft]).toEqual([[], [], [], null]);
});

it('роздріб — один рядок і не рахується як покупець', () => {
  const anon = { customerId: null, customerName: null };
  const r = buildGoodCard([line('2026-12-01', anon), line('2026-12-02', anon), line('2026-12-03')], 0, 'year', NOW);
  expect(r.summary.buyersCount).toBe(1);
  expect(r.buyers[0]).toMatchObject({ customerId: null, customerName: 'Роздріб', purchases: 2, sum: 200 });
});

it('період обрізає підсумки, але не daysLeft', () => {
  const lines = [line('2025-01-10', { qtty: 100 }), line('2026-11-01', { qtty: 9 })];
  expect(buildGoodCard(lines, 20, '90d', NOW).summary.soldQtty).toBe(9);
  expect(buildGoodCard(lines, 20, 'all', NOW).summary.soldQtty).toBe(109);
  expect(buildGoodCard(lines, 20, 'all', NOW).daysLeft).toBe(200);
});

it.each([0, -3])('залишок %i → daysLeft 0', (stock) => {
  expect(buildGoodCard([line('2026-12-01')], stock, 'year', NOW).daysLeft).toBe(0);
});

it('заповнює порожні місяці', () => {
  const r = buildGoodCard([line('2026-10-05')], 1, 'all', NOW);
  expect(r.monthly).toEqual([
    { month: '2026-10', qtty: 1, revenue: 100 },
    { month: '2026-11', qtty: 0, revenue: 0 },
    { month: '2026-12', qtty: 0, revenue: 0 },
  ]);
});
```

- [ ] **Step 3:** `pnpm --filter @unipro-crm/api test` → FAIL, `buildGoodCard` не існує.
- [ ] **Step 4:** Реалізувати `buildGoodCard`.
- [ ] **Step 5:** `pnpm --filter @unipro-crm/api test` → 8 passed; `pnpm --filter @unipro-crm/api build` → без помилок і без `*.spec.js` у `dist` (інакше виключити spec-файли в tsconfig збірки).
- [ ] **Step 6:** Commit `feat(stock): product card calculations`

---

### Task 2: API картки та документа

**Files:**
- Create: `apps/api/src/modules/shared/order-details.ts`
- Modify: `apps/api/src/modules/customers/application/customers.service.ts:268-339`
- Create: `apps/api/src/modules/stock/application/stock-card.service.ts` (окремо, бо `stock.service.ts` вже 735 рядків)
- Modify: `apps/api/src/modules/stock/stock.module.ts`, `presentation/stock.controller.ts`, `presentation/dto/stock.dto.ts`

**Interfaces:**
- Consumes: типи та `buildGoodCard`, `GoodLine` з Task 1.
- Produces:
  - `buildOrderDetails(prisma: PrismaService, doc: MirrorDocument): Promise<CustomerOrderDetailsDto>` — перенесене тіло `orderDetails` після пошуку документа.
  - `StockCardService.card(tenantId: string, sourceId: string | undefined, goodId: number, period: StockCardPeriod): Promise<StockGoodCardDto>`
  - `StockCardService.document(tenantId: string, sourceId: string | undefined, docId: string): Promise<CustomerOrderDetailsDto>`
  - `GET /stock/items/:goodId/card?period=&sourceId=` та `GET /stock/documents/:docId?sourceId=`

- [ ] **Step 1:** Винести `buildOrderDetails`; `CustomersService.orderDetails` лишає свої перевірки клієнта й викликає її.
- [ ] **Step 2:** Реалізувати `card`:
  - товар з `mirrorGood` (`nameFull ?? name`, група з `mirrorGoodsGroup`); немає → `NotFoundException('Товар не знайдено')`;
  - `totalQtty` = сума `mirror_store_stock.qtty` по всіх складах (немає рядків → 0);
  - рядки: `mirror_document_items i` JOIN `sales_facts f` за `tenantId`, `dataSourceId`, `docExternalId = i."externalDocId"`, де `i."externalGoodId" = goodId::bigint`; `GROUP BY` документ; `qtty = SUM(i.qtty)`, `sum = SUM(i.sum)`, `cogs = SUM(i.qtty * COALESCE(NULLIF(i."priceIn", 0), <priceIn товару>, 0))` — формула з `sales-facts.service.ts:114`; `isReturn = f.kind = 'RETURN'`;
  - JOIN `mirror_documents` (`id`, `docNum`, `docType`, `docSum`, `description`), LEFT JOIN `mirror_stores`, LEFT JOIN `mirror_partners` за `f."partnerExternalId"` лише коли він > 0 (`id`, `COALESCE("displayName", name)`).
- [ ] **Step 3:** Реалізувати `document`: `mirrorDocument` за `{ id, tenantId, dataSourceId }` і наявність `salesFact` з цим `docExternalId`; інакше `NotFoundException('Документ не знайдено')`.
- [ ] **Step 4:** DTO `StockCardQueryDto { sourceId?: string; period?: StockCardPeriod }` з `@IsIn(['90d','year','all'])`; `goodId` через `ParseIntPipe`; маршрути з ролями з Global Constraints.
- [ ] **Step 5:** `pnpm --filter @unipro-crm/api typecheck; pnpm --filter @unipro-crm/api test; pnpm --filter @unipro-crm/api build` → без помилок.
- [ ] **Step 6:** Якщо є локальна база з даними (`apps/api/.env`): запустити API і перевірити три запити — картка проданого товару (200, `summary.revenue` збігається з SQL-сумою за рік), `/stock/items/0/card` (404), документ приходу `docType = 1` (404). Якщо бази немає — записати це як неперевірене в звіті; не підключатися до робочої бази без дозволу власника.
- [ ] **Step 7:** Commit `feat(api): stock product card and document endpoints`

---

### Task 3: Вікно картки на сторінці залишків

**Files:**
- Create: `apps/web/src/features/stock/ProductCardModal.tsx`
- Modify: `apps/web/src/features/stock/api.ts`, `StockPage.tsx`
- Modify: `apps/web/src/features/customers/OrderDetailsModal.tsx`, `CustomerProfilePage.tsx:282`

**Interfaces:**
- Consumes: маршрути Task 2, типи Task 1.
- Produces:
  - `stockApi.card(goodId: number, period: StockCardPeriod): Promise<StockGoodCardDto>`, `stockApi.document(docId: string): Promise<CustomerOrderDetailsDto>`
  - `OrderDetailsModal` props: `{ order: StockCardDocRef | null; queryKey: unknown[]; load: (docId: string) => Promise<CustomerOrderDetailsDto>; onClose: () => void }`
  - `ProductCardModal` props: `{ goodId: number | null; onClose: () => void }`

- [ ] **Step 1:** Узагальнити `OrderDetailsModal` під нові props; на сторінці клієнта передати `customersApi.orderDetails`.
- [ ] **Step 2:** Зробити `ProductCardModal` у стилі `OrderDetailsModal` (на телефоні на весь екран, ширина `max-w-4xl`):
  - шапка: назва, код · група, «Залишок: N од.», ціна, «вистачить на ~N дн.» або «немає продажів»;
  - кнопки «90 днів» / «Рік» (за замовчуванням) / «Увесь час»;
  - підсумки: «Продано», «Виторг», «Маржа», «Покупців», «Повернення»;
  - Recharts `BarChart` по `monthly.revenue`, у підказці також кількість;
  - вкладки «Покупці» (за замовчуванням) і «Продажі» (по 25 рядків; повернення з позначкою «Повернення»);
  - рядок покупця з `customerId` веде на `/customers/:id`; клік по продажу відкриває `OrderDetailsModal` з `stockApi.document`;
  - стани «Завантаження...», «Не вдалося завантажити картку товару», «Продажів за цей період немає»;
  - `Esc` і клік по фону закривають; поки відкрито документ, `Esc` закриває лише його;
  - при зміні товару період, вкладка й сторінка скидаються.
- [ ] **Step 3:** У `StockPage` тримати `selectedGoodId`; рядки «Списку товарів» і всіх трьох таблиць «Аналітики» клікабельні (`cursor-pointer`, назва товару — `button`, щоб працювала клавіатура). Фільтри списку не скидаються після закриття.
- [ ] **Step 4:** `pnpm --filter @unipro-crm/web typecheck; pnpm --filter @unipro-crm/web build` → без помилок.
- [ ] **Step 5:** Перевірити в браузері (потрібен API з даними): відкриття зі списку й аналітики, зміна періоду, обидві вкладки, документ + `Esc`, фільтри після закриття, ширина 375px, перегляд накладної в картці клієнта працює як раніше. Без даних — записати як неперевірене.
- [ ] **Step 6:** Commit `feat(web): product card modal on stock page`
