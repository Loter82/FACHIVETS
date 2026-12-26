# Кампанії: рекламні розсилки в Telegram — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Менеджер у CRM «Кампанії» створює рекламний пост (товари, ціни, опис, фото, посилання), тестує його на персоналі й один раз розсилає схваленим клієнтам бота.

**Architecture:** Новий модуль `apps/api/src/modules/campaigns` (CRUD + пошук товарів + відправник) поверх наявного `TelegramApiService`, який отримує `sendPhoto`, inline-кнопку й обробку 429. Одержувачі фіксуються в `campaign_deliveries` у момент `send`, фоновий відправник у процесі API шле пачками й підхоплює недоставлене після перезапуску. CRM-сторінка `apps/web/src/features/campaigns` замінює заглушку.

**Tech Stack:** NestJS 10 (+ `@nestjs/platform-express` multer), Prisma 5, Jest, React 18 + TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-26-campaign-broadcasts-design.md`

## Global Constraints

- Тести: з кореня репо `node node_modules/jest/bin/jest.js -c apps/api/jest.config.js <path>` (pnpm зламаний). Типи: тимчасові `apps/api/tsconfig.tmp.json` і `apps/web/tsconfig.tmp.json` (extends `./tsconfig.json`, `noEmit`, `skipLibCheck`, `baseUrl`, paths `@/*` та `@unipro-crm/shared-types` → `../../packages/shared-types/src`; для api ще `rootDir: "../.."`), після перевірки видалити. Не створювати скрипти в корені диска.
- Prisma CLI: `node node_modules/prisma/build/index.js` із dummy `DATABASE_URL`/`DIRECT_URL`; після зміни схеми `generate`.
- `@types/multer` не встановлено, а встановити не можна (pnpm зламаний): описати власний мінімальний інтерфейс завантаженого файлу `{ buffer: Buffer; size: number; mimetype: string; originalname: string }` і перевірити `tsc`.
- Ліміти Telegram: підпис фото ≤ 1024, повідомлення ≤ 4096; швидкість ≈ 20 повідомлень/с. Токен бота й chat id у логах не друкувати.
- Усі запити до БД обмежені `tenantId`; чужий id → `NotFoundException`.
- Тексти UI й бота українською.
- **Не пушити й не деплоїти без окремого дозволу користувача** (деплой змінює IP Railway; запушені лише docs теж деплоять).

## Review Focus

- Повторне натискання «Надіслати» (подвійний клік, два вікна) не дає двох розсилок і дублів (Task 5, 6).
- Одержувачі лише схвалені клієнти з прив'язкою; персонал отримує лише тест; зняте схвалення між відправками виключає чат (Task 5).
- Перезапуск сервера посеред розсилки: недоставлені дошлються, доставлені не дублюються (Task 5).
- 429 від Telegram: чекаємо `retry_after`, а не позначаємо збій і не гальмуємо весь процес (Task 2, 5).
- Небезпечний вміст: `javascript:`/`data:` посилання, HTML у заголовку/описі/назвах, підміна типу файлу (Task 1, 3, 4).
- Довгі заголовок/опис/кілька десятків товарів не ламають ліміти 1024/4096 (Task 3).
- Пост без одержувачів і порожній пост не відправляються; редагування й видалення після відправки заборонені (Task 4, 5).

---

### Task 1: Схема, міграція, перевірки вхідних даних

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261226180000_campaigns/migration.sql`
- Create: `apps/api/src/modules/campaigns/application/campaign-validation.ts`
- Test: `apps/api/src/modules/campaigns/application/campaign-validation.spec.ts`

**Interfaces:**
- Produces (Prisma): `Campaign { id cuid, tenantId, title String, body String @default(""), linkUrl String?, linkLabel String @default("Детальніше"), items Json @default("[]"), photo Bytes?, photoMime String?, telegramFileId String?, status String @default("DRAFT") /* DRAFT|SENDING|SENT */, total Int @default(0), delivered Int @default(0), failed Int @default(0), blocked Int @default(0), createdAt, updatedAt, sentAt DateTime? ; @@index([tenantId, createdAt]); @@map("campaigns") }`; `CampaignDelivery { campaignId, chatId BigInt, status String @default("PENDING") /* PENDING|SENT|FAILED|BLOCKED */, sentAt DateTime?; @@id([campaignId, chatId]); @@index([campaignId, status]); @@map("campaign_deliveries") }`.
- Produces: `export interface CampaignItem { dataSourceId: string; goodExternalId: number; name: string; oldPrice?: number; newPrice?: number }`; `MAX_PHOTO_BYTES = 2 * 1024 * 1024`; `detectImageMime(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null` (за сигнатурою, не за заявленим типом); `isHttpUrl(s: string): boolean` (лише `http:`/`https:`, довжина ≤ 2000, парситься `new URL`); `sanitizeItems(raw: unknown): CampaignItem[]` (відкидає некоректні, обрізає `name` до 200 символів, ціни лише скінченні невід'ємні числа, максимум 30 позицій).

- [ ] **Step 1: Failing test** `campaign-validation.spec.ts`: `detectImageMime` розпізнає JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), WebP (`RIFF....WEBP`), повертає `null` для PDF/текст/порожнього буфера навіть якщо розширення «jpg»; `isHttpUrl('https://a.ua/x')` true, `'http://a.ua'` true, `'javascript:alert(1)'`, `'data:text/html,x'`, `'ftp://a'`, `''`, рядок > 2000 символів → false; `sanitizeItems` відкидає записи без `name`/`goodExternalId`, від'ємні й `NaN` ціни, обрізає довгу назву, повертає ≤ 30.
- [ ] **Step 2:** Run the spec. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `campaign-validation.ts`.
- [ ] **Step 4:** Run the spec. Expected: PASS.
- [ ] **Step 5:** Edit schema + migration SQL (`CREATE TABLE campaigns`, `campaign_deliveries`, індекси; `photo` як `BYTEA`). `prisma validate` + `generate`. Expected: valid.
- [ ] **Step 6: Commit** `feat(campaigns): schema and input validation`.

### Task 2: Telegram API: фото, кнопка, 429

**Files:**
- Modify: `apps/api/src/modules/telegram/infrastructure/telegram-api.service.ts`
- Test: `apps/api/src/modules/telegram/infrastructure/telegram-api.service.spec.ts`

**Interfaces:**
- Produces: `SendResult` розширюється: `{ ok: true; fileId?: string } | { ok: false; blocked: boolean; error: string; retryAfter?: number }`. `sendMessage(chatId, html, opts?: { replyMarkup?: Record<string, unknown> })` без змін сигнатури. Новий `sendPhoto(chatId: number | bigint, photo: { fileId: string } | { bytes: Buffer; mime: string }, caption: string, opts?: { replyMarkup?: Record<string, unknown> }): Promise<SendResult>` — з `fileId` шле JSON; з `bytes` шле `multipart/form-data` (`FormData` + `Blob`), `parse_mode: 'HTML'`; у відповіді `ok` повертає `fileId` найбільшого розміру з `result.photo`. 429 → `{ ok:false, blocked:false, retryAfter: parameters.retry_after, error }` для обох методів.

- [ ] **Step 1: Failing tests:** `sendPhoto` з `fileId` кладе `photo`, `caption`, `parse_mode:'HTML'`, `reply_markup` у JSON; з `bytes` відправляє `FormData` (є поле `photo`-файл з потрібним `type`, `caption`, `chat_id`) і не ставить свій `content-type`; відповідь Telegram з `result.photo=[{file_id:'s'},{file_id:'L'}]` → `fileId === 'L'`; HTTP 429 з `parameters.retry_after: 7` → `retryAfter === 7`, `blocked:false` (і для `sendMessage`); токен не потрапляє в текст помилки.
- [ ] **Step 2:** Run the spec. Expected: FAIL.
- [ ] **Step 3:** Implement; спільний `call()` має вміти приймати `FormData` (не серіалізувати його в JSON).
- [ ] **Step 4:** Run the whole `modules/telegram` suite. Expected: PASS, наявні тести зелені.
- [ ] **Step 5: Commit** `feat(telegram): sendPhoto, retry_after handling`.

### Task 3: Побудова повідомлення поста

**Files:**
- Create: `apps/api/src/modules/campaigns/application/campaign-message.ts`
- Test: `apps/api/src/modules/campaigns/application/campaign-message.spec.ts`

**Interfaces:**
- Consumes: `CampaignItem`, `escapeHtml`, `TELEGRAM_MAX_LEN` (з `telegram/application/sale-message`).
- Produces: `export interface CampaignContent { title: string; body: string; items: CampaignItem[]; linkUrl: string | null; linkLabel: string }`; `export const CAPTION_MAX = 1024`; `buildCampaignMessage(c: CampaignContent, hasPhoto: boolean): { parts: string[]; replyMarkup?: { inline_keyboard: Array<Array<{ text: string; url: string }>> } }`. Із фото: `parts` має рівно один елемент ≤ 1024 (підпис, обрізаний «…» без розрізання HTML-сутності). Без фото: частини ≤ 4096, рядок позиції не розрізається; кнопка лише якщо `linkUrl` є (`replyMarkup` вживається на фото чи на останній частині). Формат: `<b>title</b>`, порожній рядок, рядки «• назва — було X → зараз Y грн» (лише задані ціни: лише newPrice → «• назва — Y грн», лише oldPrice → «• назва — X грн»), порожній рядок, `body`. Ціни форматуються як `85,00`-стиль `uk-UA` з 2 знаками, ціле без копійок не спрощується.

- [ ] **Step 1: Failing tests:** заголовок жирний і екранований (`<script>` → `&lt;script&gt;`); рядки з обома цінами / лише новою / лише старою; порожні товари й порожній опис не залишають зайвих порожніх рядків; з фото при заголовку+30 товарах+довгому описі підпис ≤ 1024 і закінчується «…», без обірваної `&amp` (обрізання не всередині сутності); без фото довгий текст ділиться ≤ 4096, жоден рядок позиції не розрізаний; кнопка з `linkUrl`, `linkLabel` береться з поля (екранування не потрібне в JSON), без `linkUrl` `replyMarkup` відсутній; заголовок довший за 1024 при фото не ламає ліміт.
- [ ] **Step 2:** Run the spec. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the spec. Expected: PASS.
- [ ] **Step 5: Commit** `feat(campaigns): campaign message builder`.

### Task 4: Сервіс кампаній (CRUD, пошук товарів, фото, копія)

**Files:**
- Create: `apps/api/src/modules/campaigns/application/campaigns.service.ts`
- Test: `apps/api/src/modules/campaigns/application/campaigns.service.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`sanitizeItems`, `isHttpUrl`, `detectImageMime`, `MAX_PHOTO_BYTES`).
- Produces: `export interface CampaignDto { id: string; title: string; body: string; linkUrl: string | null; linkLabel: string; items: CampaignItem[]; hasPhoto: boolean; status: 'DRAFT' | 'SENDING' | 'SENT'; total: number; delivered: number; failed: number; blocked: number; createdAt: Date; sentAt: Date | null }`; `export interface GoodHit { dataSourceId: string; goodExternalId: number; name: string; code: string | null; price: number | null }`. `CampaignsService(prisma)`: `list(tenantId): Promise<CampaignDto[]>` (від нових); `create(tenantId, input: CampaignInput): Promise<CampaignDto>`; `update(tenantId, id, input: Partial<CampaignInput>): Promise<CampaignDto>`; `remove(tenantId, id): Promise<void>`; `setPhoto(tenantId, id, file: { buffer: Buffer; size: number }): Promise<void>` (скидає `telegramFileId`); `clearPhoto(tenantId, id)`; `getPhoto(tenantId, id): Promise<{ bytes: Buffer; mime: string }>`; `copy(tenantId, id): Promise<CampaignDto>` (нова чернетка з заголовком + « (копія)» ≤ 200, без лічильників і `telegramFileId`, з фото); `searchGoods(tenantId, q: string): Promise<GoodHit[]>` (мін. 2 символи; не видалені `deleted` ≠ 1; за назвою ILIKE, кодом, штрихкодом; `LIMIT 20`). `CampaignInput = { title: string; body?: string; linkUrl?: string | null; linkLabel?: string; items?: unknown }`.
- Rules: `title` обрізаний, не порожній, ≤ 200; `body` ≤ 3000; `linkLabel` ≤ 40; `linkUrl` лише якщо `isHttpUrl`, інакше `BadRequestException`; `update`/`remove`/`setPhoto`/`clearPhoto` лише для `DRAFT`, інакше `BadRequestException`; чужий tenant або неіснуючий id → `NotFoundException`; фото: `size ≤ MAX_PHOTO_BYTES` і `detectImageMime(buffer)` не `null` (mime береться з сигнатури), інакше `BadRequestException`.

- [ ] **Step 1: Failing tests** (мок prisma у стилі `subscribers.service.spec.ts`): створення з коректними даними; порожній заголовок і `javascript:`-посилання → BadRequest; `update` відправленого (`SENT`/`SENDING`) → BadRequest; чужий tenant → NotFound; `setPhoto` приймає PNG-буфер, відхиляє «jpg» з вмістом PDF і буфер > 2 МБ, скидає `telegramFileId`; `copy` не переносить `status/sentAt/лічильники/telegramFileId`; `searchGoods` шлях без БД для `q` коротшого за 2 символи, SQL містить `tenantId`, `LIMIT` і умову `deleted`.
- [ ] **Step 2:** Run the spec. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the spec. Expected: PASS.
- [ ] **Step 5: Commit** `feat(campaigns): campaigns service`.

### Task 5: Відправник (старт, фоновий цикл, тест)

**Files:**
- Create: `apps/api/src/modules/campaigns/application/campaign-sender.service.ts`
- Modify: `apps/api/src/modules/telegram/application/subscribers.service.ts` (метод `customerChatIds(tenantId): Promise<bigint[]>` і `staffChatIds` уже є)
- Test: `apps/api/src/modules/campaigns/application/campaign-sender.service.spec.ts`, `subscribers.service.spec.ts`

**Interfaces:**
- Consumes: `TelegramApiService.sendMessage/sendPhoto`, `buildCampaignMessage`, `SubscribersService.staffChatIds/customerChatIds/revokeByChatId`.
- Produces: `CampaignSenderService(prisma, api, subscribers)` implements `OnModuleInit/OnModuleDestroy`. `start(tenantId, id): Promise<{ total: number }>` — в одній транзакції: кампанія `DRAFT` і непорожня (є товари або опис або фото) → `BadRequestException` інакше; є інша кампанія tenant-а в `SENDING` → `ConflictException`; одержувачів 0 → `BadRequestException('Немає підключених клієнтів')`; створює `campaign_deliveries` (`PENDING`) для кожного `customerChatIds`, ставить `status='SENDING'`, `total`; умовне оновлення `WHERE status='DRAFT'` (count 0 → `ConflictException`), що виключає подвійний старт. `sendTest(tenantId, id): Promise<{ sent: number }>` — шле пост усім `staffChatIds`, без запису в `campaign_deliveries` і без зміни статусу; 0 одержувачів → `BadRequestException`. Фоновий цикл: `tick()` (періодично, ~3 с; вимкнений без токена; перший запуск після ~20 с, як `BotPollerService`) бере кампанії `SENDING`, шле порцію `PENDING`-доставок (до 20 за секунду), оновлює `status/sentAt` доставки й лічильники кампанії (`delivered/failed/blocked`), для `blocked` викликає `revokeByChatId`; на `retryAfter` пауза саме стільки секунд і доставка лишається `PENDING`; тимчасова помилка (не blocked) → `FAILED` (без повторів, лічильник `failed`); коли `PENDING` немає → `status='SENT'`, `sentAt=now`. Першу відправку фото робить файлом, зберігає `fileId` у `campaigns.telegramFileId`, далі шле за `fileId`. Кожен `tick` обгорнутий у `try/catch`, нічого не кидає назовні; один `tick` одночасно (in-memory lock).

- [ ] **Step 1: Failing tests** (моки prisma/api/subscribers): `start` створює доставки лише для клієнтів і ставить `SENDING`; другий `start` тієї ж кампанії → Conflict (умовне оновлення); `start` при іншій `SENDING` → Conflict; 0 клієнтів → BadRequest; порожній пост → BadRequest; `sendTest` шле лише персоналу, не пише доставок, не змінює статус; `tick`: усі доставляються, лічильники й `SENT`; `blocked` → `BLOCKED` + `revokeByChatId`, інші йдуть далі; `retryAfter: 3` → доставка лишається `PENDING`, цикл чекає (перевірити через фейкові таймери), без запису `FAILED`; перезапуск (новий екземпляр сервісу над тими ж даними) шле лише `PENDING`, вже `SENT` не чіпає; фото: перша відправка `bytes`, збереження `fileId`, друга за `fileId`; без токена `tick` нічого не робить.
- [ ] **Step 2:** Run the specs. Expected: FAIL.
- [ ] **Step 3:** Implement `customerChatIds` (схвалені з `partnerExternalId != null`) та `CampaignSenderService`.
- [ ] **Step 4:** Run `modules/campaigns` + `modules/telegram`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(campaigns): sender with resumable delivery`.

### Task 6: Контролер і модуль

**Files:**
- Create: `apps/api/src/modules/campaigns/presentation/campaigns.controller.ts`, `presentation/dto/campaign.dto.ts`, `campaigns.module.ts`
- Modify: `apps/api/src/app.module.ts` (підключити `CampaignsModule`), `apps/api/src/modules/telegram/telegram.module.ts` (експортувати `TelegramApiService`, `SubscribersService`)
- Test: `apps/api/src/modules/campaigns/presentation/campaigns.controller.spec.ts`

**Interfaces:**
- Produces: `@Controller('campaigns')` під `JwtAuthGuard, RolesGuard, @Roles('OWNER','ADMIN')`: `GET /` list; `POST /` create (`CampaignDto`); `PATCH /:id`; `DELETE /:id`; `POST /:id/photo` (`FileInterceptor('file', { limits: { fileSize: MAX_PHOTO_BYTES } })`, пам'ять; без файлу → 400); `DELETE /:id/photo`; `GET /:id/photo` (віддає байти з `Content-Type` і `Cache-Control: private`); `GET /goods/search?q=`; `POST /:id/test`; `POST /:id/send`; `POST /:id/copy`. DTO валідуються `class-validator`; маршрут `goods/search` оголошений ДО `:id`.

- [ ] **Step 1: Failing tests:** контролер делегує сервісам з `user.tenantId`; `POST :id/photo` без файлу → BadRequest; `goods/search` не перехоплюється маршрутом `:id` (перевірити порядок декораторів/метаданих або викликом методу); `send` повертає `{ total }`.
- [ ] **Step 2:** Run the spec. Expected: FAIL.
- [ ] **Step 3:** Implement controller, DTO, module, wiring.
- [ ] **Step 4:** Run the whole API suite and typecheck (temp tsconfig). Expected: PASS, 0 помилок.
- [ ] **Step 5: Commit** `feat(campaigns): API controller and module`.

### Task 7: CRM-сторінка «Кампанії»

**Files:**
- Create: `apps/web/src/features/campaigns/api.ts`, `CampaignsPage.tsx`, `CampaignForm.tsx`, `image-compress.ts`
- Modify: `apps/web/src/App.tsx` (маршрут `campaigns` → `CampaignsPage`), за потреби `apps/web/src/widgets/layout/AppLayout.tsx` (підпис не змінювати)
- Test: `apps/web/src/features/campaigns/image-compress.spec.ts` (якщо у web є тестовий раннер; інакше лише typecheck)

**Interfaces:**
- Consumes: ендпоїнти Task 6 і тип `CampaignDto`.
- Produces: список постів (заголовок, статус-бейдж, «доставлено/усього», «помилок», дата); кнопка «Новий пост»; форма: заголовок, пошук товарів з додаванням (поля «було» і «зараз», підставляється ціна товару в «було»), опис, посилання + підпис кнопки, фото (вибір файлу, стискання в `canvas` до ≤ 1280 px по довшій стороні, JPEG якість 0.82, перевірка ≤ 2 МБ, превʼю, «прибрати»), блок «Так побачить клієнт» (локальний рендер у Telegram-подібному вигляді), кнопки «Зберегти чернетку», «Тест собі», «Надіслати» (діалог «Надіслати N клієнтам? Це не можна скасувати.» з кількістю з `GET`-даних підключених клієнтів або з відповіді сервера), «Копіювати» для відправлених; відправлені тільки для перегляду; статус `SENDING` оновлюється опитуванням раз на 3 с; помилки показуються текстом із відповіді (`message`).
- `compressImage(file: File, maxSide?: number): Promise<Blob>` — чиста функція з вхідним розміром і поверненням `Blob` ≤ ліміту (для тесту допустимо розділити обчислення цільових розмірів у `fitSize(w: number, h: number, maxSide: number): { w: number; h: number }`, яке й тестується).

- [ ] **Step 1:** `fitSize` тест (великі landscape/portrait зменшуються пропорційно до 1280, менші не збільшуються) або, якщо раннера немає, пропустити з ледгер-нотаткою.
- [ ] **Step 2:** Implement api-клієнт, сторінку, форму, превʼю; замінити заглушку маршруту.
- [ ] **Step 3:** Typecheck web (temp tsconfig). Expected: 0 помилок; тимчасовий файл видалити.
- [ ] **Step 4: Commit** `feat(web): campaigns page`.

### Task 8: Остаточна перевірка

- [ ] **Step 1:** Повний прогін API-тестів і API typecheck. Expected: усе зелено.
- [ ] **Step 2:** `prisma validate`. Expected: valid.
- [ ] **Step 3:** Read-only перевірка SQL пошуку товарів на проді (EXPLAIN ANALYZE із `LIMIT 20` для довільного слова): час у межах сотень мс.
- [ ] **Step 4:** Фінальний рев'ю всієї гілки (найпотужніша модель) за Review Focus; Critical/Important виправити з RED→GREEN.
- [ ] **Step 5:** Merge і push лише після окремого дозволу користувача; перед пушем нагадати про зміну IP Railway.
