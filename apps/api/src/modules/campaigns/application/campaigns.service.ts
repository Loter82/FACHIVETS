import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.module';
import {
  detectImageMime,
  isHttpUrl,
  MAX_PHOTO_BYTES,
  sanitizeItems,
  type CampaignItem,
} from './campaign-validation';

const MAX_TITLE = 200;
const MAX_BODY = 3000;
const MAX_LABEL = 40;
const DEFAULT_LABEL = 'Детальніше';

export interface CampaignInput {
  title: string;
  body?: string;
  linkUrl?: string | null;
  linkLabel?: string;
  items?: unknown;
}

export interface CampaignDto {
  id: string;
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string;
  items: CampaignItem[];
  hasPhoto: boolean;
  status: 'DRAFT' | 'SENDING' | 'SENT';
  total: number;
  delivered: number;
  failed: number;
  blocked: number;
  createdAt: Date;
  sentAt: Date | null;
}

export interface GoodHit {
  dataSourceId: string;
  goodExternalId: number;
  name: string;
  code: string | null;
  price: number | null;
}

/** Поля для списків: без байтів фото (лише ознака через photoMime). */
const DTO_SELECT = {
  id: true,
  title: true,
  body: true,
  linkUrl: true,
  linkLabel: true,
  items: true,
  photoMime: true,
  status: true,
  total: true,
  delivered: true,
  failed: true,
  blocked: true,
  createdAt: true,
  sentAt: true,
} as const;

type DtoRow = {
  id: string;
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string;
  items: unknown;
  photoMime: string | null;
  status: string;
  total: number;
  delivered: number;
  failed: number;
  blocked: number;
  createdAt: Date;
  sentAt: Date | null;
};

const toDto = (r: DtoRow): CampaignDto => ({
  id: r.id,
  title: r.title,
  body: r.body,
  linkUrl: r.linkUrl,
  linkLabel: r.linkLabel,
  items: sanitizeItems(r.items),
  hasPhoto: r.photoMime != null,
  status: r.status as CampaignDto['status'],
  total: r.total,
  delivered: r.delivered,
  failed: r.failed,
  blocked: r.blocked,
  createdAt: r.createdAt,
  sentAt: r.sentAt,
});

function normalizeLink(url: string | null | undefined): string | null {
  const v = url?.trim();
  if (!v) return null;
  if (!isHttpUrl(v)) throw new BadRequestException('Посилання має починатися з http:// або https://');
  return v;
}

@Injectable()
export class CampaignsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string): Promise<CampaignDto[]> {
    const rows = await this.prisma.campaign.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      select: DTO_SELECT,
    });
    return rows.map(toDto);
  }

  private async get(tenantId: string, id: string): Promise<CampaignDto> {
    const row = await this.prisma.campaign.findFirst({ where: { tenantId, id }, select: DTO_SELECT });
    if (!row) throw new NotFoundException('Пост не знайдено');
    return toDto(row);
  }

  /** Знаходить пост tenant-а й гарантує, що це ще чернетка. */
  private async mustBeDraft(tenantId: string, id: string): Promise<void> {
    const row = await this.prisma.campaign.findFirst({ where: { tenantId, id }, select: { status: true } });
    if (!row) throw new NotFoundException('Пост не знайдено');
    if (row.status !== 'DRAFT') throw new BadRequestException('Відправлений пост змінювати не можна');
  }

  async create(tenantId: string, input: CampaignInput): Promise<CampaignDto> {
    const title = (input.title ?? '').trim().slice(0, MAX_TITLE);
    if (!title) throw new BadRequestException('Вкажіть заголовок');
    const row = await this.prisma.campaign.create({
      data: {
        tenantId,
        title,
        body: (input.body ?? '').trim().slice(0, MAX_BODY),
        linkUrl: normalizeLink(input.linkUrl),
        linkLabel: (input.linkLabel ?? '').trim().slice(0, MAX_LABEL) || DEFAULT_LABEL,
        items: sanitizeItems(input.items) as unknown as Prisma.InputJsonValue,
      },
      select: DTO_SELECT,
    });
    return toDto(row);
  }

  async update(tenantId: string, id: string, input: Partial<CampaignInput>): Promise<CampaignDto> {
    await this.mustBeDraft(tenantId, id);
    const data: Prisma.CampaignUpdateManyMutationInput = {};
    if (input.title !== undefined) {
      const title = input.title.trim().slice(0, MAX_TITLE);
      if (!title) throw new BadRequestException('Вкажіть заголовок');
      data.title = title;
    }
    if (input.body !== undefined) data.body = input.body.trim().slice(0, MAX_BODY);
    if (input.linkUrl !== undefined) data.linkUrl = normalizeLink(input.linkUrl);
    if (input.linkLabel !== undefined) data.linkLabel = input.linkLabel.trim().slice(0, MAX_LABEL) || DEFAULT_LABEL;
    if (input.items !== undefined) data.items = sanitizeItems(input.items) as unknown as Prisma.InputJsonValue;
    // status у WHERE: якщо між перевіркою й записом пост уйшов у розсилку, змін не буде.
    const res = await this.prisma.campaign.updateMany({ where: { tenantId, id, status: 'DRAFT' }, data });
    if (res.count === 0) throw new BadRequestException('Відправлений пост змінювати не можна');
    return this.get(tenantId, id);
  }

  async remove(tenantId: string, id: string): Promise<void> {
    await this.mustBeDraft(tenantId, id);
    const res = await this.prisma.campaign.deleteMany({ where: { tenantId, id, status: 'DRAFT' } });
    if (res.count === 0) throw new BadRequestException('Відправлений пост видаляти не можна');
  }

  async setPhoto(tenantId: string, id: string, file: { buffer: Buffer; size: number }): Promise<void> {
    await this.mustBeDraft(tenantId, id);
    if (file.size > MAX_PHOTO_BYTES || file.buffer.length > MAX_PHOTO_BYTES) {
      throw new BadRequestException('Фото завелике: максимум 2 МБ');
    }
    const mime = detectImageMime(file.buffer);
    if (!mime) throw new BadRequestException('Підтримуються лише JPEG, PNG та WebP');
    const res = await this.prisma.campaign.updateMany({
      where: { tenantId, id, status: 'DRAFT' },
      data: { photo: file.buffer, photoMime: mime, telegramFileId: null },
    });
    if (res.count === 0) throw new BadRequestException('Відправлений пост змінювати не можна');
  }

  async clearPhoto(tenantId: string, id: string): Promise<void> {
    await this.mustBeDraft(tenantId, id);
    await this.prisma.campaign.updateMany({
      where: { tenantId, id, status: 'DRAFT' },
      data: { photo: null, photoMime: null, telegramFileId: null },
    });
  }

  async getPhoto(tenantId: string, id: string): Promise<{ bytes: Buffer; mime: string }> {
    const row = await this.prisma.campaign.findFirst({
      where: { tenantId, id },
      select: { photo: true, photoMime: true },
    });
    if (!row?.photo || !row.photoMime) throw new NotFoundException('Фото не знайдено');
    return { bytes: Buffer.from(row.photo), mime: row.photoMime };
  }

  async copy(tenantId: string, id: string): Promise<CampaignDto> {
    const src = await this.prisma.campaign.findFirst({ where: { tenantId, id } });
    if (!src) throw new NotFoundException('Пост не знайдено');
    const suffix = ' (копія)';
    const row = await this.prisma.campaign.create({
      data: {
        tenantId,
        title: `${src.title.slice(0, MAX_TITLE - suffix.length)}${suffix}`,
        body: src.body,
        linkUrl: src.linkUrl,
        linkLabel: src.linkLabel,
        items: sanitizeItems(src.items) as unknown as Prisma.InputJsonValue,
        photo: src.photo,
        photoMime: src.photoMime,
      },
      select: DTO_SELECT,
    });
    return toDto(row);
  }

  /** Пошук товарів для поста: назва, код або штрихкод (не видалені), до 20 результатів. */
  async searchGoods(tenantId: string, q: string): Promise<GoodHit[]> {
    const term = q.trim();
    if (term.length < 2) return [];
    const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await this.prisma.$queryRaw<
      Array<{ dataSourceId: string; goodExternalId: number; name: string | null; code: string | null; price: number | null }>
    >(Prisma.sql`
      SELECT g."dataSourceId", g."externalId" AS "goodExternalId", g."name", g."code", g."priceOut" AS "price"
      FROM mirror_goods g
      WHERE g."tenantId" = ${tenantId}
        AND COALESCE(g."deleted", 0) <> 1
        AND g."name" IS NOT NULL
        AND (g."name" ILIKE ${like} OR g."code" ILIKE ${like} OR g."barcodes"::text ILIKE ${like})
      ORDER BY g."name"
      LIMIT 20
    `);
    return rows.map((r) => ({
      dataSourceId: r.dataSourceId,
      goodExternalId: Number(r.goodExternalId),
      name: r.name ?? '',
      code: r.code,
      price: r.price == null ? null : Number(r.price),
    }));
  }
}
