# Борги клієнтів: план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Вкладка «Борги» на сторінці «Клієнти»: список боржників із давністю останнього надходження та картка клієнта з усіма покупками й надходженнями, на основі синхронізованого журналу розрахунків Unipro.

**Architecture:** Журнал `dbo.uniAMSettlement` підтягується з тими самими порціями документів (заміна рядків за `fDocId`) плюс одноразовий/ремонтний прохід `SETTLEMENTS` за `fId`. Зведена таблиця `customer_balances` перераховується лише для зачеплених клієнтів. API віддає готові числа, дні й рівні підсвітки, фронт лише відображає.

**Tech Stack:** NestJS 10, Prisma 5 (Postgres), MSSQL через `MssqlAdapterService`, React 18 + TanStack Query, jest (api), vitest без jsdom (web), `@unipro-crm/shared-types`.

**Spec:** `docs/superpowers/specs/2026-12-28-customer-debts-design.md`

## Global Constraints

- Усі запити до `mirror_*`, `mirror_settlements`, `customer_balances` фільтрують `tenantId` і `dataSourceId` (у тенанта 4 джерела, лише `cmsx9fjea5q0g13qd3e24m74i` живе).
- Фронт не рахує нічого: ні сум, ні залишку, ні днів, ні рівня. Лише форматує й зіставляє `level` з класом.
- Знак балансу як в Unipro: сальдо = `SUM(sign * sum)`, мінус означає, що клієнт винен. У API борг віддається додатним числом (`debt = -balance`).
- «Надходження» = `operType = 4` (Надходження коштів). Повернення (11) і приходи (1) у «надходження» не входять. Бонуси (`uniAPayments`, рахунок 5) до боргу не належать.
- Боржник: `balance <= -1` (менше 1 грн по модулю вважаємо нулем). Анонімні партнери (`isAnonymousPartner` з `telegram/application/partner-match.service.ts`) не показуються.
- Рівні давності (дні від останнього надходження за київським «зараз»): `never` (немає надходжень), `ok` (<10), `warn` (10–19), `high` (20–29), `critical` (≥30). Київський «зараз» дає `kyivWallClockNow()` з `dashboard/application/kyiv-time.ts`.
- Помилка журналу розрахунків не зриває синк документів (ловимо, пишемо `logger.warn`).
- Тести api: з кореня репо `node node_modules/jest/bin/jest.js -c apps/api/jest.config.js <шлях>`; web: `node node_modules/vitest/vitest.mjs run --root apps/web`. pnpm не використовувати.
- Типи: тимчасовий `apps/api/tsconfig.tmp.json` (extends `./tsconfig.json`, `noEmit`, `skipLibCheck`, `rootDir "../.."`, `baseUrl "./"`, paths `@/*`→`src/*`, `@unipro-crm/shared-types`→`../../packages/shared-types/src`, include `src/**/*.ts`) і `node node_modules/typescript/bin/tsc -p apps/api/tsconfig.tmp.json` з кореня; аналогічно для web (`composite false`, `incremental false`, без `rootDir`, include `src`). Після перевірки файл видалити. Jest типи не перевіряє, `tsc` запускати завжди.
- Prisma: `node node_modules/prisma/build/index.js validate|generate --schema apps/api/prisma/schema.prisma` із фіктивними `DATABASE_URL`/`DIRECT_URL`.
- Коміти завершувати рядком `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Пуш і деплой НЕ входять у план, лише за окремим словом власника (пуш у main деплоїть прод і може змінити IP Railway).

## Review Focus

Входи й відмови, які задача не називає прямо, але які зачеплять користувача (кожен має тест у відповідній задачі):

1. Прохід `SETTLEMENTS` ще не завершений: API не показує часткових сум, віддає `ready: false` (Task 5), а фронт текст «Дані завантажуються» (Task 6).
2. Документ перепроведено, скасовано або змінив клієнта: рядки журналу замінюються, а баланс перераховується і для старого, і для нового клієнта (Task 3).
3. Збій читання журналу: синк документів іде далі (Task 3).
4. Клієнт ніколи не платив, меж 9/10, 19/20, 29/30 днів, баланс рівно −1 і −0,99 (Task 2, 5).
5. Анонімний партнер і клієнт із переплатою не потрапляють у список, а картка за прямим посиланням відкривається (Task 5).

---

### Task 1: Схема, міграція, mapper рядка журналу

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (enum `SyncEntity` + дві моделі в кінці блоку mirror-моделей)
- Create: `apps/api/prisma/migrations/20261228150000_customer_debts/migration.sql`
- Modify: `apps/api/src/modules/sync/application/unipro-mapper.ts` (додати `MirrorSettlementInput`, `mapSettlement`)
- Modify: `apps/api/src/modules/sync/presentation/dto/sync.dto.ts` (додати `SETTLEMENTS = 'SETTLEMENTS'` в enum)
- Test: `apps/api/src/modules/sync/application/settlement-mapper.spec.ts`

**Interfaces:**
- Produces:
  - Prisma `MirrorSettlement` (`@@map("mirror_settlements")`, `@@id([tenantId, dataSourceId, externalId])`): `externalId BigInt`, `contractId Int?`, `transactId BigInt`, `partnerId Int`, `docId BigInt`, `sign Int`, `sum Float`, `dateTime DateTime`, `operType Int`, `storeId Int?`, `entId Int?`, `syncedAt DateTime @default(now())`; індекси `[tenantId, dataSourceId, docId]` і `[tenantId, dataSourceId, partnerId, dateTime]`.
  - Prisma `CustomerBalance` (`@@map("customer_balances")`, `@@id([tenantId, dataSourceId, partnerId])`): `partnerId Int`, `balance Float`, `lastPaymentAt DateTime?`, `lastPaymentSum Float?`, `lastPurchaseAt DateTime?`, `purchasesCount Int @default(0)`, `paymentsCount Int @default(0)`, `updatedAt DateTime @updatedAt`; індекс `[tenantId, dataSourceId, balance]`.
  - `SyncEntity` отримує значення `SETTLEMENTS`.
  - `export function mapSettlement(ctx: MapperCtx, row: Row): MirrorSettlementInput` з полями `{ tenantId, dataSourceId, externalId: bigint, contractId: number|null, transactId: bigint, partnerId: number, docId: bigint, sign: number, sum: number, dateTime: Date, operType: number, storeId: number|null, entId: number|null }`.

- [ ] **Step 1: Failing test.** `settlement-mapper.spec.ts`: рядок `{ fId: 92100n, fContractId: 18n, fTransactId: 99421n, fEntId: 1, fPartId: 18n, fDocId: 99421n, fSign: -1, fSum: 265, fDateTime: new Date('2026-12-27T13:06:54Z'), fOperType: 2, fStoreId: 1 }` мапиться у `externalId 92100n`, `contractId 18`, `partnerId 18`, `docId 99421n`, `sign -1`, `sum 265`, `operType 2`; `fSum: null` дає `sum 0`; відсутній `fContractId` дає `contractId null`.
- [ ] **Step 2: Run** `... jest ... settlement-mapper.spec.ts`. Expected: FAIL (`mapSettlement` не існує).
- [ ] **Step 3: Implement** `mapSettlement` за образом `mapDocumentItem` (використати наявні `toBig`, `toInt`, `toFloat`, `toDate`), модель і enum у `schema.prisma`, enum у `sync.dto.ts`.
- [ ] **Step 4: Міграція.** Зберегти поточну схему (`git show HEAD:apps/api/prisma/schema.prisma > <scratchpad>/old.prisma`), потім `node node_modules/prisma/build/index.js migrate diff --from-schema-datamodel <scratchpad>/old.prisma --to-schema-datamodel apps/api/prisma/schema.prisma --script > apps/api/prisma/migrations/20261228150000_customer_debts/migration.sql`. Перевірити очима: `ALTER TYPE "SyncEntity" ADD VALUE 'SETTLEMENTS'`, дві `CREATE TABLE`, індекси; більше нічого.
- [ ] **Step 5: Validate/generate** Prisma (див. Global Constraints). Expected: `valid`, клієнт згенеровано.
- [ ] **Step 6: Run** `settlement-mapper.spec.ts`. Expected: PASS. Далі `tsc` api. Expected: без помилок.
- [ ] **Step 7: Commit** `feat(sync): schema and mapper for settlement ledger`.

### Task 2: Чиста логіка боргів (рівні, підписи, позначення)

**Files:**
- Modify: `packages/shared-types/src/customer.ts` (спільні типи `DebtLevel` і `LedgerKind`)
- Create: `apps/api/src/modules/customers/application/debt-logic.ts`
- Test: `apps/api/src/modules/customers/application/debt-logic.spec.ts`

**Interfaces:**
- Produces:
  - у `shared-types`: `export type DebtLevel = 'never' | 'ok' | 'warn' | 'high' | 'critical'` і `export type LedgerKind = 'purchase' | 'payment' | 'return' | 'supplier' | 'other'`; `debt-logic.ts` імпортує їх звідти, не оголошує вдруге
  - `export function debtLevel(lastPaymentAt: Date | null, now: Date): { days: number | null; level: DebtLevel }` (`days = Math.floor((now - lastPaymentAt)/86_400_000)`, не менше 0)
  - `export const DEBT_MIN = 1` і `export function isDebtor(balance: number): boolean` (`balance <= -DEBT_MIN`)
  - `export function ledgerKind(operType: number): { kind: LedgerKind; label: string }` (2 Продаж→purchase «Продаж»; 4→payment «Надходження коштів»; 11→return «Повернення покупцеві»; 1→supplier «Прихід»; інше→other «Операція <n>»).

- [ ] **Step 1: Failing test.** Межі: `null`→`{days:null,level:'never'}`; 9 днів `ok`; 10 `warn`; 19 `warn`; 20 `high`; 29 `high`; 30 `critical`; майбутня дата дає `days 0`, `ok`. `isDebtor(-1)` true, `isDebtor(-0.99)` false, `isDebtor(500)` false. `ledgerKind(2)`, `(4)`, `(11)`, `(1)`, `(99)` повертають перелічені `kind` і `label`.
- [ ] **Step 2: Run.** Expected: FAIL (модуля немає).
- [ ] **Step 3: Implement** у `debt-logic.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(customers): debt level and ledger kind logic`.

### Task 3: Баланси і підтягування журналу разом із документами

**Files:**
- Create: `apps/api/src/modules/sync/application/settlement-balances.service.ts`
- Modify: `apps/api/src/modules/sync/application/unipro-sync.service.ts` (`syncDocuments`, конструктор, модуль)
- Modify: `apps/api/src/modules/sync/sync.module.ts` (provider)
- Modify (тести, що конструюють `UniproSyncService`): `quick-sync.spec.ts`, `sales-feed-hook.spec.ts`, `sync-resilience.spec.ts`, `stale-jobs.spec.ts`, `prune-jobs.spec.ts`: додати новий аргумент конструктора
- Test: `apps/api/src/modules/sync/application/settlement-sync.spec.ts`

**Interfaces:**
- Consumes: `mapSettlement` (Task 1), моделі Task 1.
- Produces:
  - `SettlementBalancesService.recompute(tenantId: string, dataSourceId: string, partnerIds: number[]): Promise<void>`: для партнерів (порціями по 200) одним `INSERT ... SELECT ... GROUP BY partnerId ... ON CONFLICT (tenantId, dataSourceId, partnerId) DO UPDATE` з `mirror_settlements` (баланс = `SUM(sign*sum)`; `lastPaymentAt` = `MAX(dateTime) FILTER (WHERE operType = 4)`; `lastPaymentSum` = сума рядка з цією датою; `lastPurchaseAt` = `MAX(dateTime) FILTER (WHERE operType = 2)`; лічильники покупок і надходжень). Партнери без рядків журналу видаляються з `customer_balances`.
  - `SettlementBalancesService.recomputeAll(tenantId, dataSourceId): Promise<void>`: те саме для всіх партнерів джерела.
  - У `syncDocuments`: після `uniDocGoods` один запит `SELECT * FROM dbo.uniAMSettlement WHERE fDocId IN (<id порції>)`. У тій самій транзакції, що документи: зібрати `partnerId` наявних рядків цих документів (до видалення), видалити їх (`docId IN`), вставити нові. Після транзакції: `recompute` для об'єднання старих і нових `partnerId`. Читання журналу і перерахунок обгорнуті в `try/catch` (`logger.warn`), синк документів не падає.

- [ ] **Step 1: Failing tests** (`settlement-sync.spec.ts`, мок `prisma` і `mssql`, за образом `quick-sync.spec.ts`):
  - порція з документами 10 і 11: запит до MSSQL містить `FROM dbo.uniAMSettlement WHERE fDocId IN (10,11)`;
  - рядки старого документа (партнер 5) видаляються, нові (партнер 7) вставляються, `recompute` отримує `[5, 7]` (обидва, без дублів);
  - якщо запит журналу кидає помилку, `syncDocuments` усе одно повертає `read` і `written` документів, а `logger.warn` викликано.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** сервіс і зміну `syncDocuments`; зареєструвати провайдер; оновити конструктори у згаданих існуючих тестах.
- [ ] **Step 4: Run** `settlement-sync.spec.ts` і весь `apps/api/src/modules/sync`. Expected: PASS. `tsc` api чистий.
- [ ] **Step 5: Commit** `feat(sync): pull settlement ledger with documents and recompute balances`.

### Task 4: Сутність SETTLEMENTS: наповнення історії й контроль розбіжностей

**Files:**
- Modify: `apps/api/src/modules/sync/application/unipro-sync.service.ts` (`dispatch`, новий приватний `syncSettlements`, порядок `runFullSync`)
- Test: `apps/api/src/modules/sync/application/settlement-scan.spec.ts`; оновити `sync-resilience.spec.ts` (порядок повного синку)

**Interfaces:**
- Consumes: `mapSettlement`, `SettlementBalancesService.recomputeAll`.
- Produces: `case 'SETTLEMENTS'` у `dispatch`; `runFullSync` викликає `SETTLEMENTS` одразу після `DOCUMENTS`; `runQuickSync` без змін.

Стан проходу зберігається в `SyncCursor` сутності `SETTLEMENTS`: `watermarkInt` = останній оброблений `fId`; `watermarkHex` = ISO-час початку проходу, поки прохід іде, `null` коли завершений. Прохід «готовий» (`ready`), якщо курсор існує, `watermarkHex` порожній і `lastSuccessAt` заданий.

- [ ] **Step 1: Failing tests** (мок `mssql.query`, `prisma`):
  - немає курсора: починає прохід (`watermarkInt = 0`, `watermarkHex = <ISO>`), читає `WHERE fId > 0 ORDER BY fId` порціями по 2000, пише рядки заміною за `externalId` із `syncedAt = now`, зсуває `watermarkInt` на останній `fId`; за один прогін не більше 5 порцій або 60 с;
  - порожня порція (кінець): видаляє рядки джерела з `syncedAt < початок проходу`, викликає `recomputeAll`, скидає `watermarkHex` у `null`;
  - прохід завершений і минуло менше години від останньої звірки: жодних запитів до MSSQL;
  - звірка (раз на годину, кеш у пам'яті за `dataSourceId`): якщо `COUNT_BIG(*)` або `SUM(fSign*fSum)` (допуск 0,01) в MSSQL відрізняється від наших, `logger.warn` і новий прохід (`watermarkInt = 0`, `watermarkHex = <ISO>`); якщо збігаються, нічого;
  - `runFullSync` викликає сутності в порядку `... DOCUMENTS, SETTLEMENTS, STORE_STOCK`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `syncSettlements` (повертає `{ read, written, strategy: 'FULL' }`), `dispatch`, порядок повного синку.
- [ ] **Step 4: Run** `settlement-scan.spec.ts` і весь `apps/api/src/modules/sync`. Expected: PASS. `tsc` api чистий.
- [ ] **Step 5: Commit** `feat(sync): SETTLEMENTS scan with orphan sweep and hourly reconcile`.

### Task 5: API боргів

**Files:**
- Modify: `packages/shared-types/src/customer.ts` (типи нижче)
- Modify: `apps/api/src/modules/telegram/application/partner-match.service.ts` (експортувати `ANONYMOUS_SQL`)
- Create: `apps/api/src/modules/customers/application/debts.service.ts`
- Create: `apps/api/src/modules/customers/presentation/dto/debts.dto.ts`
- Modify: `apps/api/src/modules/customers/presentation/customers.controller.ts` (два маршрути ПЕРЕД `@Get(':id')`)
- Modify: `apps/api/src/modules/customers/customers.module.ts` (provider `DebtsService`)
- Test: `apps/api/src/modules/customers/application/debts.service.spec.ts`

**Interfaces:**
- Consumes: `debtLevel`, `isDebtor`, `ledgerKind`, `DEBT_MIN` (Task 2); `customer_balances`, `mirror_settlements` (Task 1); `DataSourceResolverService`; `kyivWallClockNow`.
- Produces (`shared-types`, `DebtLevel` і `LedgerKind` вже додані в Task 2):
  - `export type DebtSort = 'debt' | 'lastPayment' | 'name'`
  - `export interface DebtListQuery { sourceId?: string; search?: string; sort?: DebtSort; page?: number; pageSize?: number }`
  - `export interface DebtListItemDto { partnerId: number; name: string; phones: string[]; debt: number; lastPaymentAt: string | null; lastPaymentSum: number | null; daysSincePayment: number | null; level: DebtLevel; lastPurchaseAt: string | null }`
  - `export interface DebtListResponse { ready: boolean; items: DebtListItemDto[]; total: number; totalDebt: number }`
  - `export interface DebtLedgerRowDto { id: string; at: string; kind: LedgerKind; label: string; docNum: string | null; amount: number; balanceAfter: number }`
  - `export interface DebtDetailDto { ready: boolean; partnerId: number; name: string; phones: string[]; debt: number; totalPurchased: number; totalPaid: number; totalReturned: number; lastPaymentAt: string | null; daysSincePayment: number | null; level: DebtLevel; rows: DebtLedgerRowDto[]; total: number }`
  - `export interface DebtDetailQuery { sourceId?: string; page?: number; pageSize?: number }`
- Produces (сервіс): `DebtsService.list(tenantId: string, sourceId: string | undefined, q: DebtListQuery): Promise<DebtListResponse>` і `DebtsService.detail(tenantId, sourceId, partnerId: number, q: DebtDetailQuery): Promise<DebtDetailDto>`.
- Маршрути (ролі `OWNER`, `ADMIN`, `MANAGER`, `VIEWER`): `GET /customers/debts`, `GET /customers/debts/:partnerId`.

Поведінка: `ready` = курсор `SETTLEMENTS` завершений (див. Task 4); якщо не готовий, `list` повертає `{ ready: false, items: [], total: 0, totalDebt: 0 }` без запиту до `customer_balances`. Список: `customer_balances` + `mirror_partners` (ім'я = `displayName ?? name`, телефони з `phones`), фільтр `balance <= -1` і `ANONYMOUS_SQL`, пошук за іменем, сортування `debt` (за замовчуванням, більший борг першим), `lastPayment` (без надходжень і найдавніші першими), `name`; `daysSincePayment` і `level` через `debtLevel(lastPaymentAt, kyivWallClockNow())`; `totalDebt` = сума боргів по всіх боржниках фільтру. Картка: рядки `mirror_settlements` партнера, найновіші першими, пагінація (за замовчуванням 100), `balanceAfter` рахує SQL віконною функцією `SUM(sign*sum) OVER (ORDER BY "dateTime", "externalId")`, `amount` = `sum` (додатне), `docNum` з `mirror_documents.docNum` за `externalId = docId`, підсумки `totalPurchased/Paid/Returned` агрегатом з фільтром за `operType` 2/4/11; для клієнта без рядків або нульового балансу повертає нулі, не 404. Усі `BigInt` у відповіді рядками.

- [ ] **Step 1: Failing tests** (`debts.service.spec.ts`, мок `prisma` через `$queryRaw`/`findFirst`): `ready=false` → порожній результат і `customer_balances` не читається; рядок із `lastPaymentAt` 25 днів тому → `level 'high'`, `daysSincePayment 25`; рядок без `lastPaymentAt` → `level 'never'`; `debt` додатний (`balance -22335` → `22335`); `totalDebt` дорівнює сумі; картка віддає `amount` додатним, `kind`/`label` із `ledgerKind`, `BigInt`-id рядком; картка без рядків дає `rows: []`, `debt: 0`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** типи, сервіс, DTO (`class-validator` за образом `customer.dto.ts`), маршрути, провайдер; експортувати `ANONYMOUS_SQL`.
- [ ] **Step 4: Run** `debts.service.spec.ts` і `apps/api/src/modules/customers`. Expected: PASS. `tsc` api чистий.
- [ ] **Step 5: Commit** `feat(customers): debts list and ledger API`.

### Task 6: Інтерфейс: вкладка «Борги» і картка боргу

**Files:**
- Modify: `apps/web/src/features/customers/api.ts` (`debts`, `debtDetail`)
- Create: `apps/web/src/features/customers/debt-view.ts` (чиста відповідність `level` → клас і тексти)
- Create: `apps/web/src/features/customers/DebtsTab.tsx`
- Create: `apps/web/src/features/customers/DebtDetailPage.tsx`
- Modify: `apps/web/src/features/customers/CustomersListPage.tsx` (вкладки «Усі клієнти» / «Борги» через `?tab=debts`)
- Modify: `apps/web/src/App.tsx` (маршрут `customers/debts/:partnerId`)
- Test: `apps/web/src/features/customers/debt-view.spec.ts`

**Interfaces:**
- Consumes: типи `DebtListResponse`, `DebtDetailDto`, `DebtLevel` (Task 5).
- Produces: `export function levelClass(level: DebtLevel): string` (`never`/`critical`→`bg-error/10 text-error`, `high`→`bg-warning/20 text-warning`, `warn`→`bg-warning/10 text-warning`, `ok`→`''`); `export function levelText(level: DebtLevel, days: number | null): string` (`never`→«не платив», інакше `«${days} дн. тому»`).

Правило: компоненти не рахують нічого, лише показують поля відповіді. `ready: false` показує «Дані завантажуються, спробуйте за кілька хвилин».

- [ ] **Step 1: Failing test** `debt-view.spec.ts`: `levelClass` для п'яти рівнів, `levelText('never', null)` = «не платив», `levelText('high', 25)` = «25 дн. тому».
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run --root apps/web`. Expected: FAIL.
- [ ] **Step 3: Implement** `debt-view.ts`, `api.ts`, `DebtsTab` (таблиця: клієнт, борг, останнє надходження з датою й давністю, остання покупка; пошук, сортування, пагінація, рядок підсвічено `levelClass`, клік веде на `/customers/debts/:partnerId`), `DebtDetailPage` (підсумки зверху: борг, куплено, сплачено, повернено; таблиця рядків з датою, типом, документом, сумою й залишком; кольори за `kind`), вкладки та маршрут. Дати показувати як є, без перерахунку часового поясу.
- [ ] **Step 4: Run** vitest і `tsc` web. Expected: PASS, без помилок.
- [ ] **Step 5: Commit** `feat(web): debts tab and ledger page`.

### Task 7: Підсумкова перевірка й підготовка до розгортання

**Files:** зміни коду відсутні (перевірка й нотатки).

- [ ] **Step 1:** Повний набір api: `node node_modules/jest/bin/jest.js -c apps/api/jest.config.js`. Expected: усі набори зелені.
- [ ] **Step 2:** Повний набір web (vitest) і `tsc` для api та web. Expected: зелено, без помилок.
- [ ] **Step 3:** `prisma validate`. Expected: `valid`.
- [ ] **Step 4:** Підготувати для власника коротку інструкцію розгортання: пуш у main дає деплой, міграція застосується сама, IP Railway може змінитися (попередити заздалегідь), після деплою прохід `SETTLEMENTS` піде порціями у повних синках; перевірка: `SELECT balance FROM customer_balances WHERE "partnerId"=18 AND "dataSourceId"='cmsx9fjea5q0g13qd3e24m74i'` має дати −22335 (допуск 0,01), і 2–3 клієнти звіряються з Unipro вручну. Пуш не виконувати.
