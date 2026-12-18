import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  SegmentCustomerDto,
  SegmentKey,
  SegmentsQuery,
  SegmentsResponse,
  SegmentSummaryDto,
  ValueTier,
} from '@unipro-crm/shared-types';
import { PrismaService } from '@/prisma/prisma.module';
import { DataSourceResolverService } from '../../shared/data-source-resolver.service';
import { classifyCustomers, type SegmentInput } from './segments.logic';

const SEGMENTS: Array<{ key: SegmentKey; label: string; hint: string }> = [
  { key: 'new', label: 'Нові', hint: 'Перша покупка за останні 30 днів' },
  { key: 'active', label: 'Активні', hint: 'Купували за останні 30 днів' },
  { key: 'cooling', label: 'Охолоджуються', hint: 'Остання покупка 31–90 днів тому' },
  { key: 'sleeping', label: 'Сплячі', hint: 'Остання покупка 91–365 днів тому' },
  { key: 'lost', label: 'Втрачені', hint: 'Не купували понад рік' },
];

interface Row {
  id: string;
  name: string | null;
  orders: bigint | number;
  sales: number | null;
  returns: number | null;
  cogs: number | null;
  first_at: Date | null;
  last_at: Date | null;
}

@Injectable()
export class SegmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: DataSourceResolverService,
  ) {}

  async overview(tenantId: string, q: SegmentsQuery): Promise<SegmentsResponse> {
    const dataSourceId = await this.resolver.resolve(tenantId, q.sourceId);
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, q.pageSize ?? 25));

    // Агрегати по клієнту з готової customer_daily_stats; клієнтів сотні, тож
    // класифікуємо в пам'яті — правила прозорі й покриті тестами.
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT p.id, p."displayName" AS name,
             SUM(s."ordersCount") AS orders,
             SUM(s."salesSum") AS sales,
             SUM(s."returnsSum") AS returns,
             SUM(s.cogs) AS cogs,
             MIN(s."firstSaleAt") AS first_at,
             MAX(s."lastSaleAt") AS last_at
      FROM customer_daily_stats s
      JOIN mirror_partners p
        ON p."tenantId" = s."tenantId"
       AND p."dataSourceId" = s."dataSourceId"
       AND p."externalId" = s."partnerExternalId"
      WHERE s."tenantId" = ${tenantId} AND s."dataSourceId" = ${dataSourceId}
      GROUP BY p.id, p."displayName"
    `);

    const inputs: Array<SegmentInput & { netCogs: number }> = rows.map((r) => ({
      id: r.id,
      name: r.name ?? '—',
      ordersCount: Number(r.orders),
      revenue: Number(r.sales ?? 0) - Number(r.returns ?? 0),
      cogs: Number(r.cogs ?? 0),
      netCogs: Number(r.cogs ?? 0),
      firstSaleAt: r.first_at,
      lastSaleAt: r.last_at,
    }));
    const all = classifyCustomers(inputs, Date.now());

    const summary: SegmentSummaryDto[] = SEGMENTS.map((s) => {
      const inSeg = all.filter((c) => c.segment === s.key);
      const tiers: Record<ValueTier, number> = { A: 0, B: 0, C: 0 };
      for (const c of inSeg) tiers[c.tier] += 1;
      return {
        ...s,
        count: inSeg.length,
        revenue: inSeg.reduce((sum, c) => sum + c.revenue, 0),
        tiers,
      };
    });

    const term = q.search?.trim().toLowerCase();
    const filtered = all
      .filter((c) => !q.segment || c.segment === q.segment)
      .filter((c) => !q.tier || c.tier === q.tier)
      .filter((c) => !term || c.name.toLowerCase().includes(term))
      .sort((a, b) => b.revenue - a.revenue);

    const items: SegmentCustomerDto[] = filtered
      .slice((page - 1) * pageSize, page * pageSize)
      .map((c) => ({
        id: c.id,
        name: c.name,
        ordersCount: c.ordersCount,
        revenue: c.revenue,
        profit: c.revenue - c.cogs,
        firstSaleAt: c.firstSaleAt?.toISOString() ?? null,
        lastSaleAt: c.lastSaleAt?.toISOString() ?? null,
        daysSince: c.daysSince,
        segment: c.segment,
        tier: c.tier,
      }));

    return { summary, items, total: filtered.length, page, pageSize };
  }
}
