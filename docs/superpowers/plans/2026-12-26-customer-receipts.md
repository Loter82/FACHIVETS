# Чеки покупцям у Telegram — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Клієнт ділиться номером у боті, власник у CRM прив'язує його до партнера й схвалює, після чого клієнт отримує повідомлення лише про свої покупки.

**Architecture:** Розширюємо модуль `apps/api/src/modules/telegram`. `telegram_subscribers` отримує `phone`, `dataSourceId`, `partnerExternalId`, `clientSinceAt`: порожній `partnerExternalId` = персонал (стрічка всіх продажів, як зараз), заповнений = клієнт (лише свої). Нова таблиця `customer_sale_notifications` (PK документ+чат) дає дедуп по чату. `SalesFeedService` після стрічки персоналу робить прохід по клієнтах. CRM-сторінка Telegram показує телефон, підказки збігів, прив'язку й схвалення.

**Tech Stack:** NestJS 10, Prisma 5 (raw SQL для запитів), Jest, React 18 + TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-26-customer-receipts-design.md`

## Global Constraints

- Тести: з кореня репо `node node_modules/jest/bin/jest.js -c apps/api/jest.config.js <path>` (pnpm зламаний). Типи: тимчасовий `apps/api/tsconfig.tmp.json` (extends `./tsconfig.json`, `noEmit`, `rootDir: "../.."`, paths `@/*` та `@unipro-crm/shared-types` → `../../packages/shared-types/src`), після перевірки видалити.
- Prisma CLI: `node node_modules/prisma/build/index.js` із dummy `DATABASE_URL`/`DIRECT_URL`.
- Час у повідомленнях: `mirror_documents.dateTime` — київський настінний час, збережений як UTC; показувати без перетворення пояса (як `sale-message.ts`).
- Токен бота ніде не друкувати й не зберігати.
- Правило дедуп чек↔видаткова зі стрічки не змінювати; логіку дашборда не чіпати.
- Тексти бота й UI — українською. Телефони й chat id не логуються.
- **Не пушити й не деплоїти без окремого дозволу користувача** (кожен деплой змінює IP Railway).

## Review Focus

- Клієнт ніколи не отримує стрічку персоналу, а персонал — клієнтських повідомлень (Task 4, 6).
- Чужий контакт (`contact.user_id != from.id`) не приймається (Task 2).
- Підписника з телефоном без прив'язки не можна схвалити «випадково» як персонал (Task 3).
- Після схвалення клієнт отримує рівно один останній чек (історія), навіть якщо він старший за добу, і більше старих покупок не отримує; нова покупка одразу після схвалення не дублюється (Task 4, 5).
- Збій/блокування одного чату не зупиняє інших і не дублює відправку (Task 6).
- Кілька партнерів з одним телефоном: авто-прив'язки немає (Task 3).
- Після /stop чи зняття схвалення розсилка припиняється (Task 2, 6).

---

### Task 1: Схема, міграція, ключ телефону

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (модель `TelegramSubscriber`, нова `CustomerSaleNotification`)
- Create: `apps/api/prisma/migrations/20261226120000_customer_receipts/migration.sql`
- Create: `apps/api/src/modules/telegram/application/phone.ts`
- Test: `apps/api/src/modules/telegram/application/phone.spec.ts`

**Interfaces:**
- Produces: `phoneKey(raw: string | null | undefined): string | null` — лише цифри; якщо цифр < 9 → `null`; інакше останні 9 цифр. `normalizePhone(raw: string): string` — лише цифри (для збереження).
- Produces (Prisma): `TelegramSubscriber` + `phone String?`, `dataSourceId String?`, `partnerExternalId Int?`, `clientSinceAt DateTime?`, `historySentAt DateTime?`; модель `CustomerSaleNotification { tenantId, dataSourceId, documentExternalId BigInt, chatId BigInt, sentAt DateTime @default(now()); @@id([tenantId, dataSourceId, documentExternalId, chatId]); @@map("customer_sale_notifications") }`.

- [ ] **Step 1: Failing test** `phone.spec.ts`: `phoneKey('+380 (67) 123-45-67') === '671234567'`, `phoneKey('0671234567') === '671234567'`, `phoneKey('671234567') === '671234567'`, `phoneKey('12345') === null`, `phoneKey(null) === null`, `phoneKey('+380671234567') === phoneKey('067 123 45 67')`; `normalizePhone('+38 067-123') === '38067123'`.
- [ ] **Step 2:** Run the spec. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `phone.ts`.
- [ ] **Step 4:** Run the spec. Expected: PASS.
- [ ] **Step 5:** Edit schema + write migration SQL (`ALTER TABLE telegram_subscribers ADD COLUMN ...`; `CREATE TABLE customer_sale_notifications (...)` з PK із 4 колонок; індекс на `telegram_subscribers("tenantId","partnerExternalId")`). Run `prisma validate` (dummy env) and `prisma generate`. Expected: valid, client generated.
- [ ] **Step 6: Commit** `feat(telegram): customer subscriber schema and phone key`.

### Task 2: Бот: контакт, /start, /stop

**Files:**
- Modify: `apps/api/src/modules/telegram/infrastructure/telegram-api.service.ts` (типи `TelegramUpdate.message`: `from.id: number`, `contact?: { phone_number: string; user_id?: number }`; `sendMessage(chatId, html, opts?: { replyMarkup?: Record<string, unknown> })` додає `reply_markup` у тіло)
- Modify: `apps/api/src/modules/telegram/application/subscribers.service.ts` (`handleUpdate`)
- Test: `telegram-api.service.spec.ts` (reply_markup передається), `subscribers.service.spec.ts` (нові кейси)

**Interfaces:**
- Consumes: `normalizePhone` (Task 1).
- Produces: `handleUpdate(tenantId, u)` обробляє: `/start` (новий → створює неохвалений запис і просить поділитися номером клавіатурою `request_contact`; існуючий → статус-повідомлення), `message.contact` (приймає лише якщо `contact.user_id === from.id`; зберігає `phone = normalizePhone(...)`; відповідає «Дякуємо, очікуйте підтвердження» і прибирає клавіатуру `remove_keyboard`), `/stop` (знімає `approved`, відповідає підтвердженням). Чужий контакт → відмова повідомленням, нічого не зберігається.

- [ ] **Step 1: Failing tests** (subscribers): новий /start створює запис і надсилає повідомлення з `replyMarkup.keyboard[0][0].request_contact === true`; контакт зі `user_id === from.id` зберігає `phone` (цифри); контакт із чужим `user_id` НЕ зберігає і відповідає відмовою; контакт від невідомого чату створює запис із телефоном; `/stop` ставить `approved:false`; `/start` для схваленого клієнта (partnerExternalId задано) відповідає текстом про чеки, для схваленого персоналу — як раніше. API: `sendMessage` з `opts.replyMarkup` кладе `reply_markup` у запит.
- [ ] **Step 2:** Run both specs. Expected: FAIL.
- [ ] **Step 3:** Implement у двох файлах.
- [ ] **Step 4:** Run both specs. Expected: PASS; наявні тести стрічки персоналу зелені.
- [ ] **Step 5: Commit** `feat(telegram): phone sharing, contact validation and /stop`.

### Task 3: Підказки збігів, прив'язка, схвалення

**Files:**
- Create: `apps/api/src/modules/telegram/application/partner-match.service.ts`
- Modify: `subscribers.service.ts` (`list`, `link`, `setApproved`), `presentation/telegram.controller.ts`, `presentation/dto/telegram.dto.ts`, `telegram.module.ts` (provider)
- Test: `partner-match.service.spec.ts` (SQL-форма + ключ), `subscribers.service.spec.ts`

**Interfaces:**
- Consumes: `phoneKey`.
- Produces:
  - `export interface PartnerCandidate { dataSourceId: string; partnerExternalId: number; name: string; cardNumber: string | null }`
  - `PartnerMatchService.byPhone(tenantId: string, phone: string): Promise<PartnerCandidate[]>` — `mirror_partners` tenant-а, у яких будь-який елемент `phones` (JSON-масив рядків) через `right(regexp_replace(t,'\D','','g'),9)` дорівнює `phoneKey(phone)`; виключає `groupId = 3` (постачальники); без ключа → `[]`; `LIMIT 10`.
  - `PartnerMatchService.search(tenantId: string, q: string): Promise<PartnerCandidate[]>` — за іменем (`ILIKE`) або номером картки, мін. довжина `q` 2, `LIMIT 20`.
  - `SubscriberDto` розширюється: `phone: string | null; partner: PartnerCandidate | null; candidates: PartnerCandidate[]` (кандидати лише для неприв'язаних з телефоном).
  - `SubscribersService.link(tenantId, id, target: { dataSourceId: string; partnerExternalId: number } | null): Promise<void>` — перевіряє, що партнер існує в tenant-і (інакше `NotFoundException`); `null` знімає прив'язку й `approved`.
  - `SubscribersService.setApproved(tenantId, id, approved, opts?: { asStaff?: boolean })` — якщо `approved` і підписник має `phone`, але без прив'язки, і `asStaff !== true` → `BadRequestException`; при схваленні клієнта (є `partnerExternalId`) записує `clientSinceAt = now()` і скидає `historySentAt = null`; зняття схвалення завжди дозволене.
  - Controller: `GET partners/search?q=`, `PATCH subscribers/:id/link` (`{dataSourceId, partnerExternalId} | {unlink:true}`), `PATCH subscribers/:id` приймає `{approved, asStaff?}`. Усі під `@Roles('OWNER','ADMIN')`; `setApproved` для чужого id за tenant-ом → `NotFoundException` (виправляє відкладений мінор).

- [ ] **Step 1: Failing tests:** `byPhone` формує SQL з ключем останніх 9 цифр і виключенням групи 3, без ключа не звертається до БД; `list` додає `candidates` лише неприв'язаним з телефоном; кілька кандидатів → прив'язка не виставляється автоматично; `setApproved(true)` для підписника з телефоном без прив'язки → `BadRequestException`, з `asStaff:true` проходить, з прив'язкою проходить і ставить `clientSinceAt`; `link` на неіснуючого партнера → `NotFoundException`; `link(null)` скидає `approved`.
- [ ] **Step 2:** Run specs. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run specs. Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): partner match, link and guarded approval`.

### Task 4: Повідомлення клієнту й запит продажів клієнта

**Files:**
- Modify: `apps/api/src/modules/telegram/application/sale-message.ts` (додати `formatCustomerReceiptMessages(sale: SaleForMessage): string[]`, повторно використати розбиття/екранування)
- Modify: `apps/api/src/modules/telegram/application/new-sales.query.ts` (винести спільні умови продажу в приватний SQL-фрагмент, щоб запит персоналу й клієнта не розходились; додати `findCustomerSales`)
- Test: `sale-message.spec.ts`, `new-sales.query.spec.ts`

**Interfaces:**
- Produces: `formatCustomerReceiptMessages` — шапка «🧾 Дякуємо за покупку!», рядок «Дата: …» (настінний час), повний перелік «• назва × к-сть», «Разом: … грн»; без назви партнера; ділиться до 4096; HTML екранується.
- Produces: `findLatestCustomerSale(prisma, tenantId, dataSourceId, partnerExternalId: number, chatId: bigint): Promise<NewSale | null>` — той самий набір умов продажу й дедуп по чату, але БЕЗ обмеження доби й без `since`; `ORDER BY dateTime DESC, externalId DESC LIMIT 1`.
- Produces: `findCustomerSales(prisma, tenantId, dataSourceId, partnerExternalId: number, chatId: bigint, since: Date, limit: number): Promise<NewSale[]>` — ті самі умови продажу, що й у `findNewSales` (docType 2/4, `itemsCount>0`, вік ≥ 1 хв, `dateTime` у межах доби, правило пари чек↔накладна), але: `d."partnerId" = partnerExternalId`, `d."createdAt" >= since`, НЕ у `sale_notifications`, НЕ у `customer_sale_notifications` для цього `chatId`; без виключення партнера «база».

- [ ] **Step 1: Failing tests:** формат: містить «Дякуємо за покупку», усі позиції, «Разом», НЕ містить назви партнера; довгий чек ділиться ≤ 4096; SQL-форма `findLatestCustomerSale`: порядок `DESC`, `LIMIT 1`, немає умов `since` і «1 day»; `findCustomerSales`: містить `customer_sale_notifications`, `partnerId`, параметр `since`, і не містить `sale_notifications n` для staff-маркера; наявні 3 тести форми `findNewSales` лишаються зеленими.
- [ ] **Step 2:** Run specs. Expected: FAIL.
- [ ] **Step 3:** Implement; після рефакторингу запит персоналу має давати той самий SQL-вигляд (тести форми).
- [ ] **Step 4:** Run specs. Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): customer receipt message and customer sales query`.

### Task 5: Прохід по клієнтах у стрічці

**Files:**
- Modify: `application/sales-feed.service.ts`, `application/subscribers.service.ts` (`staffChatIds(tenantId)`, `customerSubscribers(tenantId, dataSourceId)`; `approvedChatIds` перейменувати/замінити на `staffChatIds`)
- Test: `sales-feed.service.spec.ts`

**Interfaces:**
- Produces: `staffChatIds(tenantId): Promise<bigint[]>` — approved і `partnerExternalId = null`. `customerSubscribers(tenantId, dataSourceId): Promise<{ id: string; chatId: bigint; partnerExternalId: number; since: Date; historySent: boolean }[]>` — approved, `partnerExternalId` не null, `dataSourceId` збігається, `since = clientSinceAt` (інакше підписника пропускаємо).
- `markHistorySent(tenantId, id): Promise<void>` ставить `historySentAt = now()`.
- Behaviour у `SalesFeedService.run`: спершу персонал (як зараз, але без раннього виходу, коли персоналу немає), потім клієнти: для кожного клієнта: якщо `!historySent` — `findLatestCustomerSale`, надіслати його (клієнтський формат) і після повної доставки або якщо продажів немає — `markHistorySent` (при збої доставки не ставити, повторимо в наступному циклі); потім `findCustomerSales(..., limit 10)`, надсилання `formatCustomerReceiptMessages`; після повної доставки всіх частин — запис у `customer_sale_notifications` (`createMany skipDuplicates`); `blocked` → `revokeByChatId`; помилка одного чату не перериває інші; клієнт ніколи не отримує повідомлення стрічки персоналу, персонал — повідомлень клієнтів.

- [ ] **Step 1: Failing tests:** (а) клієнт із прив'язкою отримує лише чек свого партнера, формат клієнтський; (б) персонал не отримує клієнтський чек і навпаки; (в) без персоналу клієнти все одно обслуговуються; (г) блокування чату клієнта → `revokeByChatId`, інший клієнт отримує своє; (д) часткова доставка (друга частина впала) → маркер НЕ ставиться; (е) повторний цикл не шле вдруге (маркер є); (ж) підписник без `clientSinceAt` пропускається; (ж1) після схвалення надсилається останній чек навіть старший за добу, `markHistorySent` викликається, старіші за нього не надсилаються; (ж2) якщо останній чек уже новіший за `since`, він іде один раз; (ж3) збій доставки історії → `markHistorySent` не викликається; (ж4) історії немає → `markHistorySent` викликається; (з) токен вимкнений → нічого.
- [ ] **Step 2:** Run spec. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run spec + весь модуль telegram. Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): deliver receipts to linked customers`.

### Task 6: CRM-сторінка

**Files:**
- Modify: `apps/web/src/features/telegram/api.ts`, `apps/web/src/features/telegram/TelegramPage.tsx`

**Interfaces:**
- Consumes: DTO з Task 3 (`phone`, `partner`, `candidates`), ендпоїнти `GET partners/search`, `PATCH subscribers/:id/link`, `PATCH subscribers/:id` `{approved, asStaff?}`.

- [ ] **Step 1:** Оновити типи й клієнт API (`telegramApi.link`, `.unlink`, `.searchPartners`, `.setApproved(id, approved, asStaff?)`).
- [ ] **Step 2:** Сторінка: стовпці телефон, партнер (ім'я + картка); для підписника з телефоном без прив'язки — список кандидатів кнопками «Прив'язати» і поле пошуку партнера за іменем/карткою (debounce 300 мс); кнопка «Схвалити» неактивна, поки є телефон і немає прив'язки, окрема кнопка «Схвалити як персонал» з підтвердженням; «Відв'язати» для прив'язаних; підписники без телефону — як раніше.
- [ ] **Step 3:** Typecheck web через тимчасовий tsconfig. Expected: 0 помилок. Тимчасовий файл видалити.
- [ ] **Step 4: Commit** `feat(web): link and approve Telegram customers`.

### Task 7: Остаточна перевірка

- [ ] **Step 1:** Повний прогін API-тестів (`node node_modules/jest/bin/jest.js -c apps/api/jest.config.js`) і API typecheck. Expected: усе зелено.
- [ ] **Step 2:** `prisma validate` із dummy env. Expected: valid.
- [ ] **Step 3:** Фінальний рев'ю всієї гілки (найпотужніша модель) за Review Focus; Critical/Important виправити з RED→GREEN.
- [ ] **Step 4:** Merge і push робити лише після окремого дозволу користувача; перед пушем попередити про зміну IP Railway.
