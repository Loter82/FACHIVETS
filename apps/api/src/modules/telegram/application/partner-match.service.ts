import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.module';
import { phoneKey } from './phone';

export interface PartnerCandidate {
  dataSourceId: string;
  partnerExternalId: number;
  name: string;
  cardNumber: string | null;
}

interface Row {
  dataSourceId: string;
  partnerExternalId: number;
  name: string | null;
  cardNumber: string | null;
}

/** Група «Постачальники» в Unipro: постачальників клієнтами бота не вважаємо. */
const SUPPLIER_GROUP_ID = 3;

/** Анонімні партнери: роздріб («Покупець основний»/без імені) і «база» — клієнтами бота бути не можуть. */
const ANONYMOUS_NAMES = ['', 'покупець основний', 'база'];
export function isAnonymousPartner(name: string | null | undefined): boolean {
  return ANONYMOUS_NAMES.includes((name ?? '').trim().toLowerCase());
}

/** Той самий список для SQL-умов (константа, не користувацький ввід). */
export const ANONYMOUS_SQL = Prisma.raw(
  `lower(btrim(COALESCE(p."displayName", p."name", ''))) NOT IN (${ANONYMOUS_NAMES.map((n) => `'${n}'`).join(', ')})`,
);

const toCandidate = (r: Row): PartnerCandidate => ({
  dataSourceId: r.dataSourceId,
  partnerExternalId: Number(r.partnerExternalId),
  name: r.name?.trim() ?? '',
  cardNumber: r.cardNumber ?? null,
});

/** Підбір партнерів Unipro для підписника бота: за телефоном (підказки) і вручну (пошук). */
@Injectable()
export class PartnerMatchService {
  constructor(private readonly prisma: PrismaService) {}

  /** Партнери, у яких будь-який телефон збігається за останніми 9 цифрами. */
  async byPhone(tenantId: string, phone: string): Promise<PartnerCandidate[]> {
    const key = phoneKey(phone);
    if (!key) return [];
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT p."dataSourceId", p."externalId" AS "partnerExternalId",
             COALESCE(p."displayName", p."name") AS "name", p."cardNumber"
      FROM mirror_partners p
      WHERE p."tenantId" = ${tenantId}
        AND COALESCE(p."groupId", 0) <> ${SUPPLIER_GROUP_ID}
        AND ${ANONYMOUS_SQL}
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(p."phones") t
          WHERE right(regexp_replace(t, '\\D', '', 'g'), 9) = ${key}
        )
      ORDER BY p."name" NULLS LAST
      LIMIT 10
    `);
    return rows.map(toCandidate);
  }

  /** Ручний пошук за іменем або номером картки. */
  async search(tenantId: string, q: string): Promise<PartnerCandidate[]> {
    const term = q.trim();
    if (term.length < 2) return [];
    const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT p."dataSourceId", p."externalId" AS "partnerExternalId",
             COALESCE(p."displayName", p."name") AS "name", p."cardNumber"
      FROM mirror_partners p
      WHERE p."tenantId" = ${tenantId}
        AND COALESCE(p."groupId", 0) <> ${SUPPLIER_GROUP_ID}
        AND ${ANONYMOUS_SQL}
        AND (COALESCE(p."displayName", p."name", '') ILIKE ${like} OR p."cardNumber" ILIKE ${like})
      ORDER BY p."name" NULLS LAST
      LIMIT 20
    `);
    return rows.map(toCandidate);
  }

  async get(tenantId: string, dataSourceId: string, partnerExternalId: number): Promise<PartnerCandidate | null> {
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT p."dataSourceId", p."externalId" AS "partnerExternalId",
             COALESCE(p."displayName", p."name") AS "name", p."cardNumber"
      FROM mirror_partners p
      WHERE p."tenantId" = ${tenantId}
        AND p."dataSourceId" = ${dataSourceId}
        AND p."externalId" = ${partnerExternalId}
      LIMIT 1
    `);
    return rows[0] ? toCandidate(rows[0]) : null;
  }
}
