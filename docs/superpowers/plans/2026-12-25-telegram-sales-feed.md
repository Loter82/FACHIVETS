# Telegram-стрічка продажів — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Після кожного синку документів надсилати схваленим підписникам у Telegram по одному повідомленню на новий продаж (клієнт, час, повний список товарів, сума).

**Architecture:** Новий Nest-модуль `telegram` (`apps/api/src/modules/telegram`): клієнт Bot API на `fetch`, long polling для `/start`, сервіс стрічки, який після DOCUMENTS-синку шукає ще не надіслані продажі. Підписники й журнал надісланого лежать у Postgres. Сторінка в CRM керує схваленням. `SyncModule` імпортує `TelegramModule` (не навпаки), `UniproSyncService` викликає стрічку без `await`.

**Tech Stack:** NestJS 10, Prisma 5 (міграція SQL вручну), Jest, React 18 + TanStack Query, Telegram Bot API через `fetch` (Node 18+).

**Spec:** `docs/superpowers/specs/2026-12-25-telegram-sales-feed-design.md`

## Global Constraints

- Токен: змінна `TELEGRAM_BOT_TOKEN`; без неї модуль вимкнений: ні polling, ні відправки, API `status` повертає `enabled:false`.
- Продаж: `mirror_documents` зі `state = 0` і `docType IN (2, 4)`. Чек (4) пропускається лише якщо є видаткова (2, `state=0`) з тим самим `treeId` (не `NULL`, не `''`, не `'.'`) **або** тим самим `transactId` (не `NULL`, не `0`). Предикати з `shared/unipro/doc-sql.ts` НЕ змінювати і НЕ використовувати.
- Партнер із назвою «база» (без урахування регістру й пробілів, як `isGenericBuyer` у `customers/application/segments.logic.ts`) не сповіщається; «покупець основний» показується як «Роздріб».
- Кожен документ сповіщається рівно один раз: `UNIQUE(tenantId, dataSourceId, documentExternalId)`.
- Не слати історію: лише документи, чий рядок у `mirror_documents` створено (`createdAt`) після першої ініціалізації стрічки для джерела і чий `dateTime` не старший за 24 години.
- Ліміт 20 продажів на один цикл; решту шле наступний цикл.
- Час у повідомленні: київський настінний час із Unipro (у mirror_documents.dateTime він збережений як UTC — без перетворення поясу), формат `DD.MM.YYYY HH:mm`. Parse mode `HTML`, усі дані з БД екрануються (`&`, `<`, `>`).
- Одне повідомлення ≤ 4096 символів; довший текст ділиться по рядках, сума останнім рядком останньої частини, шапка (клієнт, час) лише в першій.
- Помилка Telegram або стрічки НІКОЛИ не ламає синк. `403` від Telegram знімає схвалення підписника.
- Ролі API сторінки: `OWNER`, `ADMIN`. Усі тексти інтерфейсу українською.
- Пуш/деплой лише за окремим дозволом користувача (кожен пуш змінює вихідний IP Railway).

## Review Focus

- Перший запуск на живій базі не розсилає історію (тест: baseline-ініціалізація не створює повідомлень).
- Документ, чиї позиції ще не синхронізовані (`itemsCount > 0`, а рядків позицій менше): не надсилати зараз, надіслати в наступному циклі, не втрачати.
- Перезапуск процесу між відправкою та записом у журнал не дає дублів і не губить продаж (спочатку запис `PENDING`-ознаки неприйнятний: пишемо в журнал після успішної відправки хоча б одному підписнику; без жодного схваленого підписника документи НЕ позначаються надісланими, лише baseline).
- Товар без назви (`mirror_goods` без рядка або `name IS NULL`) показується як «Товар №<externalGoodId>», а не `undefined`.
- Назва клієнта чи товару зі спецсимволами HTML не ламає повідомлення.

---

### Task 1: Форматер повідомлення (чиста функція)

**Files:**
- Create: `apps/api/src/modules/telegram/application/sale-message.ts`
- Test: `apps/api/src/modules/telegram/application/sale-message.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface SaleLine { name: string; qtty: number; sum: number }
  export interface SaleForMessage {
    partnerName: string | null; // null/порожнє → «Роздріб»
    dateTime: Date;
    lines: SaleLine[];
    total: number;
  }
  export const TELEGRAM_MAX_LEN = 4096;
  export function formatSaleMessages(sale: SaleForMessage): string[];
  export function escapeHtml(s: string): string;
  ```

- [ ] **Step 1: Write the failing tests** (`sale-message.spec.ts`), кожен окремим `it`:
  - один товар: результат — масив із 1 рядка, що містить `Клієнт:`, назву клієнта, `01.12.2026 09:05` для `new Date('2026-12-01T07:05:00Z')`, `Цвях 50 × 2` і `Разом: 1 234,50 грн`;
  - `partnerName` = `'Покупець основний'` або `null` → у тексті `Роздріб`;
  - назва `A&B <x>` стає `A&amp;B &lt;x&gt;`;
  - 200 рядків із довгими назвами: кілька частин, кожна `<= 4096`, шапка лише у `[0]`, `Разом:` лише в останній, жоден рядок позиції не розрізаний;
  - кількість `2.5` → `2,5`, ціле `3` → `3` (без `.0`).
- [ ] **Step 2: Run** `cd apps/api && npx jest src/modules/telegram/application/sale-message.spec.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement `formatSaleMessages`**: шапка `🛒 <b>Новий продаж</b>`, `Клієнт: …`, `Час: …`, порожній рядок, позиції `• назва × к-сть`, наприкінці `<b>Разом: … грн</b>` (формат чисел `uk-UA`, 2 знаки для суми). Дата через `Intl.DateTimeFormat('uk-UA', {timeZone:'Europe/Kyiv', …})` зібрана в `DD.MM.YYYY HH:mm` (як `isWorkingHour` у `sync/application/sync-plan.ts`). Ділити по рядках з лімітом `TELEGRAM_MAX_LEN`, резервуючи місце під підсумок.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): sale message formatter`.

---

### Task 2: Схема БД і міграція

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (додати моделі в кінець)
- Create: `apps/api/prisma/migrations/20261225120000_telegram_sales_feed/migration.sql`

**Interfaces:**
- Produces (Prisma-моделі, назви таблиць через `@@map`):
  - `TelegramSubscriber` → `telegram_subscribers`: `id String @id @default(cuid())`, `tenantId String`, `chatId BigInt`, `username String?`, `firstName String?`, `approved Boolean @default(false)`, `createdAt`, `updatedAt @updatedAt`, `@@unique([tenantId, chatId])`.
  - `SaleNotification` → `sale_notifications`: `tenantId`, `dataSourceId`, `documentExternalId BigInt`, `sentAt DateTime @default(now())`, `@@id([tenantId, dataSourceId, documentExternalId])`.
  - `TelegramFeedState` → `telegram_feed_state`: `tenantId`, `dataSourceId`, `baselineAt DateTime`, `@@id([tenantId, dataSourceId])`.
- Consumes: існуючі `tenants` (FK не потрібен, як у `sales_facts`).

- [ ] **Step 1:** Додати три моделі до `schema.prisma` за патерном `SalesFact`.
- [ ] **Step 2:** Написати `migration.sql` вручну (CREATE TABLE ×3 + unique/PK), формат як у `20261207180000_item_avg_costs/migration.sql`.
- [ ] **Step 3: Run** `cd apps/api && npx prisma validate && npx prisma generate` — Expected: schema valid, клієнт згенеровано.
- [ ] **Step 4: Commit** `feat(telegram): subscribers, feed state and sent-sales tables`.

---

### Task 3: Клієнт Telegram Bot API

**Files:**
- Create: `apps/api/src/modules/telegram/infrastructure/telegram-api.service.ts`
- Test: `apps/api/src/modules/telegram/infrastructure/telegram-api.service.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface TelegramUpdate {
    update_id: number;
    message?: { chat: { id: number }; text?: string; from?: { username?: string; first_name?: string } };
  }
  export type SendResult = { ok: true } | { ok: false; blocked: boolean; error: string };
  @Injectable() export class TelegramApiService {
    readonly enabled: boolean;                       // є TELEGRAM_BOT_TOKEN
    sendMessage(chatId: number | bigint, html: string): Promise<SendResult>;
    getUpdates(offset: number, timeoutSec: number): Promise<TelegramUpdate[]>;
  }
  ```
  `blocked = true` для HTTP 403 і 400 із `chat not found`.

- [ ] **Step 1: Write the failing tests:** підміняють `global.fetch`; `sendMessage` викликає `https://api.telegram.org/bot<TOKEN>/sendMessage` з `parse_mode:'HTML'`, `disable_web_page_preview:true`; відповідь 403 → `{ok:false, blocked:true}`; мережева помилка → `{ok:false, blocked:false}`; без токена `enabled=false`, `sendMessage` не викликає `fetch`; токен ніколи не потрапляє в текст помилки.
- [ ] **Step 2: Run** `npx jest src/modules/telegram/infrastructure` — Expected: FAIL.
- [ ] **Step 3: Implement** через `fetch` (AbortController, таймаут `timeoutSec+10` с для `getUpdates`, 15 с для `sendMessage`). Токен читати з `process.env.TELEGRAM_BOT_TOKEN` у конструкторі.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): bot api client`.

---

### Task 4: Підписники та polling бота

**Files:**
- Create: `apps/api/src/modules/telegram/application/subscribers.service.ts`
- Create: `apps/api/src/modules/telegram/application/bot-poller.service.ts`
- Test: `apps/api/src/modules/telegram/application/subscribers.service.spec.ts`

**Interfaces:**
- Consumes: `TelegramApiService` (Task 3), моделі Task 2, `PrismaService` з `@/prisma/prisma.module`.
- Produces:
  ```ts
  @Injectable() export class SubscribersService {
    handleUpdate(tenantId: string, u: TelegramUpdate): Promise<void>;   // /start
    list(tenantId: string): Promise<Array<{ id: string; chatId: string; username: string|null; firstName: string|null; approved: boolean; createdAt: Date }>>;
    setApproved(tenantId: string, id: string, approved: boolean): Promise<void>;
    approvedChatIds(tenantId: string): Promise<bigint[]>;
    revokeByChatId(tenantId: string, chatId: bigint): Promise<void>;
  }
  @Injectable() export class BotPollerService implements OnModuleInit, OnModuleDestroy {}
  ```
  Tenant для підписників: єдиний активний `Tenant` (проєкт одно-тенантний на практиці): `BotPollerService` бере перший `tenants.status='ACTIVE'`.

- [ ] **Step 1: Write the failing tests** (Prisma підмінений, як у `sync/application/prune-jobs.spec.ts`): `/start` від нового chatId створює запис `approved=false` і викликає `sendMessage` з текстом очікування схвалення; повторний `/start` не скидає `approved=true` і відповідає «Ви вже підключені»; текст без `/start` ігнорується; `revokeByChatId` ставить `approved=false`.
- [ ] **Step 2: Run** `npx jest src/modules/telegram/application/subscribers.service.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement `SubscribersService`** (`upsert` по `(tenantId, chatId)`). **`BotPollerService`**: якщо `!api.enabled` — нічого не запускає; інакше цикл `getUpdates(offset, 25)`, offset = `last update_id + 1` у пам'яті, на помилку пауза 5 с, `onModuleDestroy` зупиняє цикл. Старт із затримкою 20 с (як `AutoSyncCronService`).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): subscriber handling and bot polling`.

---

### Task 5: Сервіс стрічки продажів

**Files:**
- Create: `apps/api/src/modules/telegram/application/sales-feed.service.ts`
- Create: `apps/api/src/modules/telegram/application/new-sales.query.ts`
- Test: `apps/api/src/modules/telegram/application/sales-feed.service.spec.ts`
- Test (інтеграційний SQL, на живій схемі не запускається в CI; перевіряється вручну у Task 7): достатньо unit-тестів сервісу з підміненим `findNewSales`.

**Interfaces:**
- Consumes: `formatSaleMessages` (Task 1), `SubscribersService`, `TelegramApiService`, `PrismaService`.
- Produces:
  ```ts
  export interface NewSale { documentExternalId: bigint; partnerName: string|null; dateTime: Date; total: number; lines: SaleLine[] }
  export function findNewSales(prisma: PrismaService, tenantId: string, dataSourceId: string, baselineAt: Date, limit: number): Promise<NewSale[]>;
  @Injectable() export class SalesFeedService {
    notifyNewSales(tenantId: string, dataSourceId: string): Promise<void>;   // не кидає виняток
  }
  ```
- `findNewSales` — raw SQL: документи `docType IN (2,4)`, `state=0`, `createdAt >= baselineAt`, `dateTime > now() - interval '1 day'`, відсутні в `sale_notifications`, відсіяні чеки за правилом із Global Constraints, партнер не «база», `itemsCount = 0 OR (число рядків у mirror_document_items для документа) >= itemsCount`; JOIN партнера (`mirror_partners.externalId = d."partnerId"`, назва `displayName`/`name`) і позицій (`mirror_goods` по `externalGoodId::bigint`, назва `name`, fallback «Товар №<id>»); `ORDER BY d."dateTime" ASC LIMIT $limit`.

- [ ] **Step 1: Write the failing tests** (`findNewSales`, підписники й API підмінені):
  - перший виклик для джерела без `telegram_feed_state`: створює state з `baselineAt=now`, нічого не шле, `findNewSales` не викликається;
  - немає схвалених підписників: нічого не шле й **не** записує `sale_notifications`;
  - 2 нові продажі й 2 підписники: 4 виклики `sendMessage`, 2 записи в `sale_notifications`;
  - для продажу, що не вмістився в один текст, шле всі частини по порядку;
  - один підписник повертає `blocked` → `revokeByChatId` викликано, інший отримує;
  - усі відправки продажу невдалі (не blocked) → запис у журнал НЕ створюється;
  - виняток усередині (`findNewSales` кидає) не пробивається назовні, лише `logger.warn`;
  - паралельний виклик для того ж джерела, поки попередній іде, миттєво повертається (in-memory захист).
- [ ] **Step 2: Run** `npx jest src/modules/telegram/application/sales-feed.service.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement `SalesFeedService`** (ліміт 20, `sale_notifications.createMany({skipDuplicates:true})` після успішної відправки хоча б одному підписнику) і `findNewSales`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): sales feed service`.

---

### Task 6: Модуль, підключення до синку, API

**Files:**
- Create: `apps/api/src/modules/telegram/telegram.module.ts`
- Create: `apps/api/src/modules/telegram/presentation/telegram.controller.ts`
- Create: `apps/api/src/modules/telegram/presentation/dto/telegram.dto.ts`
- Modify: `apps/api/src/app.module.ts` (імпорт модуля), `apps/api/src/modules/sync/sync.module.ts` (імпорт `TelegramModule`), `apps/api/src/modules/sync/application/unipro-sync.service.ts` (виклик після успішного DOCUMENTS)
- Modify: `apps/api/src/modules/sync/application/quick-sync.spec.ts` (провайдер-заглушка `SalesFeedService`)
- Test: `apps/api/src/modules/sync/application/sales-feed-hook.spec.ts`

**Interfaces:**
- Consumes: `SalesFeedService.notifyNewSales`, `SubscribersService`, `TelegramApiService.enabled`.
- Produces HTTP (`@Controller('telegram')`, guards як у `customers/presentation/segments.controller.ts`, `@Roles('OWNER','ADMIN')`):
  - `GET /telegram/status` → `{ enabled: boolean }`
  - `GET /telegram/subscribers` → масив із `SubscribersService.list`
  - `PATCH /telegram/subscribers/:id` body `{ approved: boolean }` → `{ ok: true }`
- Hook: у `runEntitySync` після `DOCUMENTS` зі `status === 'SUCCESS'` викликається `void this.salesFeed.notifyNewSales(tenantId, dataSourceId)` (також з `runFullSync` через той самий шлях).

- [ ] **Step 1: Write the failing test** `sales-feed-hook.spec.ts`: успішний DOCUMENTS-прогін викликає `notifyNewSales` рівно раз; прогін STORE_STOCK не викликає; FAILED DOCUMENTS не викликає; `notifyNewSales`, що відхиляє проміс, не змінює результат синку.
- [ ] **Step 2: Run** `npx jest src/modules/sync` — Expected: FAIL (новий тест) і наявні `quick-sync.spec.ts` падають без заглушки (виправляється в Step 3).
- [ ] **Step 3: Implement** модуль, контролер (валідація `@IsBoolean()`, tenantId з `@CurrentUser()`; редагувати можна лише підписників свого tenant), хук у `UniproSyncService`, заглушки в існуючих спеках.
- [ ] **Step 4: Run** `npx jest` (весь набір API) — Expected: усі PASS, жодного падіння, яке не пояснюється цією зміною. `npx nest build` — Expected: без помилок.
- [ ] **Step 5: Commit** `feat(telegram): wire sales feed into sync, add subscribers API`.

---

### Task 7: Сторінка в CRM

**Files:**
- Create: `apps/web/src/features/telegram/api.ts`
- Create: `apps/web/src/features/telegram/TelegramPage.tsx`
- Modify: `apps/web/src/App.tsx` (route `telegram`), `apps/web/src/widgets/layout/AppLayout.tsx` (пункт меню «Telegram», іконка `Send` з `lucide-react`, після «Синхронізація»)

**Interfaces:**
- Consumes: HTTP із Task 6; `http` з `@/shared/lib/http` (патерн `features/segments/api.ts`).
- Produces: `telegramApi.status()`, `telegramApi.subscribers()`, `telegramApi.setApproved(id, approved)`; маршрут `/telegram`.

- [ ] **Step 1:** Реалізувати `api.ts` і `TelegramPage` у стилі `SegmentsPage`: якщо `enabled=false`: блок з інструкцією (створити бота в @BotFather, додати `TELEGRAM_BOT_TOKEN` у Railway); інакше таблиця підписників (імʼя/username, дата, перемикач «Отримує продажі» через `useMutation` + інвалідація запиту), порожній стан «Попросіть людину відкрити бота й натиснути Start».
- [ ] **Step 2: Typecheck** новий код (локально web-typecheck має сторонні помилки через зламаний лінк `shared-types`; перевіряти файли `features/telegram/*` окремим tsconfig зі шляхом до `packages/shared-types/src`, як для сегментів). Expected: у нових файлах 0 помилок.
- [ ] **Step 3: Ручна перевірка на проді після дозволеного користувачем деплою:** `/telegram` відкривається; `enabled` відповідає наявності токена.
- [ ] **Step 4: Commit** `feat(telegram): subscribers page in CRM`.

---

### Task 8: Запуск у проді (разом із користувачем)

**Files:** немає змін коду (за потреби: запис у памʼять проєкту).

- [ ] **Step 1:** Користувач створює бота в @BotFather і додає `TELEGRAM_BOT_TOKEN` у Railway (це редеплой; користувач додає новий IP клієнту).
- [ ] **Step 2:** Пуш лише з окремого дозволу користувача. Перед пушем попередити про зміну IP; після деплою повідомити новий IP (див. памʼять `railway-ip-breaks-sync`).
- [ ] **Step 3: Перевірка:** користувач натискає Start у боті; у `/telegram` з'являється підписник; схвалити; зробити/дочекатися нового продажу: повідомлення приходить за 1–2 хв. У БД: `select count(*) from sale_notifications` росте; `select * from telegram_feed_state` має один рядок із `baselineAt` часу першого циклу (історія не розіслана).
- [ ] **Step 4:** Перевірити логи Railway: немає `Telegram` помилок і синк-циклів із відставанням.
