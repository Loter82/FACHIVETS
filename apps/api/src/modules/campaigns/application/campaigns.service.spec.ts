import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '@/prisma/prisma.module';
import { CampaignsService } from './campaigns.service';
import { MAX_PHOTO_BYTES } from './campaign-validation';

interface Row {
  id: string;
  tenantId: string;
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string;
  items: unknown;
  photo: Buffer | null;
  photoMime: string | null;
  telegramFileId: string | null;
  status: string;
  total: number;
  delivered: number;
  failed: number;
  blocked: number;
  createdAt: Date;
  sentAt: Date | null;
}

type Where = { id?: string; tenantId?: string; status?: string };
const matches = (r: Row, w: Where) =>
  (w.id === undefined || r.id === w.id) &&
  (w.tenantId === undefined || r.tenantId === w.tenantId) &&
  (w.status === undefined || r.status === w.status);

function setup() {
  const rows: Row[] = [];
  const sql: Array<{ sql: string; values: unknown[] }> = [];
  const prisma = {
    campaign: {
      findMany: async ({ where }: { where: Where }) =>
        rows.filter((r) => matches(r, where)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      findFirst: async ({ where }: { where: Where }) => rows.find((r) => matches(r, where)) ?? null,
      create: async ({ data }: { data: Partial<Row> }) => {
        const row: Row = {
          id: `c${rows.length + 1}`,
          tenantId: '',
          title: '',
          body: '',
          linkUrl: null,
          linkLabel: 'Детальніше',
          items: [],
          photo: null,
          photoMime: null,
          telegramFileId: null,
          status: 'DRAFT',
          total: 0,
          delivered: 0,
          failed: 0,
          blocked: 0,
          createdAt: new Date(Date.now() + rows.length),
          sentAt: null,
          ...data,
        };
        rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Where; data: Partial<Row> }) => {
        let count = 0;
        for (const r of rows) {
          if (!matches(r, where)) continue;
          Object.assign(r, data);
          count++;
        }
        return { count };
      },
      deleteMany: async ({ where }: { where: Where }) => {
        const keep = rows.filter((r) => !matches(r, where));
        const count = rows.length - keep.length;
        rows.length = 0;
        rows.push(...keep);
        return { count };
      },
    },
    $queryRaw: async (q: { sql: string; values: unknown[] }) => {
      sql.push({ sql: q.sql, values: q.values });
      return [];
    },
  } as unknown as PrismaService;
  return { rows, sql, service: new CampaignsService(prisma) };
}

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const good = { dataSourceId: 'ds', goodExternalId: 1, name: 'Цвях', oldPrice: 10, newPrice: 8 };

describe('CampaignsService', () => {
  it('створює чернетку й повертає DTO без байтів фото', async () => {
    const { service } = setup();
    const dto = await service.create('t1', { title: '  Товар дня  ', body: 'Опис', items: [good] });
    expect(dto).toMatchObject({ title: 'Товар дня', body: 'Опис', status: 'DRAFT', hasPhoto: false, items: [good] });
    expect(dto).not.toHaveProperty('photo');
  });

  it('порожній заголовок і небезпечне посилання відхиляються', async () => {
    const { service } = setup();
    await expect(service.create('t1', { title: '   ' })).rejects.toThrow(BadRequestException);
    await expect(service.create('t1', { title: 'x', linkUrl: 'javascript:alert(1)' })).rejects.toThrow(BadRequestException);
    await expect(service.create('t1', { title: 'x', linkUrl: 'https://a.ua' })).resolves.toMatchObject({ linkUrl: 'https://a.ua' });
  });

  it('довгі заголовок, опис і підпис кнопки обрізаються', async () => {
    const { service } = setup();
    const dto = await service.create('t1', { title: 'я'.repeat(500), body: 'ф'.repeat(5000), linkLabel: 'к'.repeat(100) });
    expect(dto.title).toHaveLength(200);
    expect(dto.body).toHaveLength(3000);
    expect(dto.linkLabel).toHaveLength(40);
  });

  it('update доступний лише для чернетки', async () => {
    const { rows, service } = setup();
    const dto = await service.create('t1', { title: 'A' });
    await service.update('t1', dto.id, { title: 'B' });
    expect(rows[0]!.title).toBe('B');
    rows[0]!.status = 'SENT';
    await expect(service.update('t1', dto.id, { title: 'C' })).rejects.toThrow(BadRequestException);
    rows[0]!.status = 'SENDING';
    await expect(service.remove('t1', dto.id)).rejects.toThrow(BadRequestException);
    expect(rows).toHaveLength(1);
  });

  it('чужий tenant або неіснуючий id → NotFound', async () => {
    const { service } = setup();
    const dto = await service.create('t1', { title: 'A' });
    await expect(service.update('t2', dto.id, { title: 'B' })).rejects.toThrow(NotFoundException);
    await expect(service.remove('t2', dto.id)).rejects.toThrow(NotFoundException);
    await expect(service.getPhoto('t2', dto.id)).rejects.toThrow(NotFoundException);
    await expect(service.copy('t2', dto.id)).rejects.toThrow(NotFoundException);
    await expect(service.setPhoto('t2', dto.id, { buffer: png, size: png.length })).rejects.toThrow(NotFoundException);
  });

  it('remove видаляє чернетку', async () => {
    const { rows, service } = setup();
    const dto = await service.create('t1', { title: 'A' });
    await service.remove('t1', dto.id);
    expect(rows).toHaveLength(0);
  });

  it('фото: приймає PNG, mime береться з сигнатури, скидає telegramFileId', async () => {
    const { rows, service } = setup();
    const dto = await service.create('t1', { title: 'A' });
    rows[0]!.telegramFileId = 'OLD';
    await service.setPhoto('t1', dto.id, { buffer: png, size: png.length });
    expect(rows[0]!.photoMime).toBe('image/png');
    expect(rows[0]!.telegramFileId).toBeNull();
    expect((await service.list('t1'))[0]!.hasPhoto).toBe(true);
    expect(await service.getPhoto('t1', dto.id)).toEqual({ bytes: png, mime: 'image/png' });
  });

  it('фото: PDF під виглядом зображення і файл > 2 МБ відхиляються', async () => {
    const { service } = setup();
    const dto = await service.create('t1', { title: 'A' });
    const pdf = Buffer.from('%PDF-1.7 not an image');
    await expect(service.setPhoto('t1', dto.id, { buffer: pdf, size: pdf.length })).rejects.toThrow(BadRequestException);
    await expect(
      service.setPhoto('t1', dto.id, { buffer: png, size: MAX_PHOTO_BYTES + 1 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('clearPhoto прибирає фото', async () => {
    const { rows, service } = setup();
    const dto = await service.create('t1', { title: 'A' });
    await service.setPhoto('t1', dto.id, { buffer: png, size: png.length });
    await service.clearPhoto('t1', dto.id);
    expect(rows[0]!.photo).toBeNull();
    expect(rows[0]!.photoMime).toBeNull();
  });

  it('copy робить нову чернетку без лічильників, статусу й telegramFileId, але з фото', async () => {
    const { rows, service } = setup();
    const dto = await service.create('t1', { title: 'Акція', items: [good], linkUrl: 'https://a.ua' });
    await service.setPhoto('t1', dto.id, { buffer: png, size: png.length });
    Object.assign(rows[0]!, { status: 'SENT', sentAt: new Date(), total: 9, delivered: 8, failed: 1, telegramFileId: 'F' });
    const copy = await service.copy('t1', dto.id);
    expect(copy).toMatchObject({ title: 'Акція (копія)', status: 'DRAFT', total: 0, delivered: 0, failed: 0, blocked: 0, sentAt: null, hasPhoto: true });
    expect(rows[1]!.telegramFileId).toBeNull();
    expect(rows[1]!.id).not.toBe(rows[0]!.id);
  });

  it('copy не перевищує 200 символів заголовка', async () => {
    const { service } = setup();
    const dto = await service.create('t1', { title: 'я'.repeat(200) });
    expect((await service.copy('t1', dto.id)).title.length).toBeLessThanOrEqual(200);
  });

  it('list повертає лише пости свого tenant', async () => {
    const { service } = setup();
    await service.create('t1', { title: 'A' });
    await service.create('t2', { title: 'B' });
    expect((await service.list('t1')).map((c) => c.title)).toEqual(['A']);
  });

  describe('searchGoods', () => {
    it('коротший за 2 символи запит не йде в БД', async () => {
      const { sql, service } = setup();
      expect(await service.searchGoods('t1', ' a ')).toEqual([]);
      expect(sql).toHaveLength(0);
    });

    it('шукає за назвою/кодом/штрихкодом у межах tenant, без видалених, з лімітом', async () => {
      const { sql, service } = setup();
      await service.searchGoods('t1', 'плівка');
      expect(sql).toHaveLength(1);
      expect(sql[0]!.sql).toContain('"tenantId"');
      expect(sql[0]!.sql).toMatch(/deleted/);
      expect(sql[0]!.sql).toMatch(/barcodes/);
      expect(sql[0]!.sql).toMatch(/LIMIT 20/);
      expect(sql[0]!.values).toContain('t1');
      expect(sql[0]!.values).toContain('%плівка%');
    });

    it('спецсимволи LIKE в запиті екрануються', async () => {
      const { sql, service } = setup();
      await service.searchGoods('t1', '50%_x');
      expect(sql[0]!.values).toContain('%50\\%\\_x%');
    });
  });
});
