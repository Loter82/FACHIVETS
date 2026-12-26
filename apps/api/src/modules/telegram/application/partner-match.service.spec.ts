import type { PrismaService } from '@/prisma/prisma.module';
import { PartnerMatchService } from './partner-match.service';

function setup(rows: unknown[] = []) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const prisma = {
    $queryRaw: async (q: { sql: string; values: unknown[] }) => {
      calls.push({ sql: q.sql, values: q.values });
      return rows;
    },
  } as unknown as PrismaService;
  return { calls, service: new PartnerMatchService(prisma) };
}

describe('PartnerMatchService.byPhone', () => {
  it('шукає за ключем останніх 9 цифр і виключає постачальників (група 3)', async () => {
    const { calls, service } = setup();
    await service.byPhone('t1', '+380 67 123-45-67');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.values).toContain('671234567');
    expect(calls[0]!.sql).toMatch(/jsonb_array_elements_text/);
    expect(calls[0]!.sql).toMatch(/"groupId"/);
    expect(calls[0]!.sql).toMatch(/LIMIT/i);
  });

  it('нецифрові символи в телефонах партнерів прибираються (регулярка \D дійшла до SQL)', async () => {
    const { calls, service } = setup();
    await service.byPhone('t1', '0671234567');
    expect(calls[0]!.sql).toContain("regexp_replace(t, '\\D', '', 'g')");
  });

  it('виключає роздрібного «Покупця основного» і «базу»', async () => {
    const { calls, service } = setup();
    await service.byPhone('t1', '0671234567');
    await service.search('t1', 'Іван');
    for (const c of calls) {
      expect(c.sql).toContain("'покупець основний'");
      expect(c.sql).toContain("'база'");
    }
  });

  it('без придатного ключа не звертається до БД', async () => {
    const { calls, service } = setup();
    expect(await service.byPhone('t1', '123')).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('повертає кандидатів у вигляді PartnerCandidate', async () => {
    const { service } = setup([
      { dataSourceId: 'ds', partnerExternalId: 7, name: 'Іваненко', cardNumber: '123' },
    ]);
    expect(await service.byPhone('t1', '0671234567')).toEqual([
      { dataSourceId: 'ds', partnerExternalId: 7, name: 'Іваненко', cardNumber: '123' },
    ]);
  });
});

describe('PartnerMatchService.search', () => {
  it('коротший за 2 символи запит не виконується', async () => {
    const { calls, service } = setup();
    expect(await service.search('t1', 'a')).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('шукає за іменем або карткою з обмеженням', async () => {
    const { calls, service } = setup();
    await service.search('t1', 'Іван');
    expect(calls[0]!.sql).toMatch(/ILIKE/i);
    expect(calls[0]!.sql).toMatch(/"cardNumber"/);
    expect(calls[0]!.sql).toMatch(/LIMIT/i);
  });
});

describe('PartnerMatchService.get', () => {
  it('повертає null, якщо партнера немає', async () => {
    const { service } = setup([]);
    expect(await service.get('t1', 'ds', 5)).toBeNull();
  });
});
