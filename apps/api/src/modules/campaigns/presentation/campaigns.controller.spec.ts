import { BadRequestException } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import type { JwtPayload } from '@unipro-crm/shared-types';
import type { CampaignSenderService } from '../application/campaign-sender.service';
import type { CampaignsService } from '../application/campaigns.service';
import { CampaignsController } from './campaigns.controller';

const user = { tenantId: 't1' } as JwtPayload;

function setup() {
  const campaigns = {
    list: jest.fn().mockResolvedValue(['L']),
    create: jest.fn().mockResolvedValue({ id: 'c1' }),
    update: jest.fn().mockResolvedValue({ id: 'c1' }),
    remove: jest.fn().mockResolvedValue(undefined),
    setPhoto: jest.fn().mockResolvedValue(undefined),
    clearPhoto: jest.fn().mockResolvedValue(undefined),
    getPhoto: jest.fn().mockResolvedValue({ bytes: Buffer.from([1]), mime: 'image/png' }),
    copy: jest.fn().mockResolvedValue({ id: 'c2' }),
    searchGoods: jest.fn().mockResolvedValue([]),
  };
  const sender = {
    start: jest.fn().mockResolvedValue({ total: 5 }),
    sendTest: jest.fn().mockResolvedValue({ sent: 1 }),
  };
  const controller = new CampaignsController(
    campaigns as unknown as CampaignsService,
    sender as unknown as CampaignSenderService,
  );
  return { campaigns, sender, controller };
}

describe('CampaignsController', () => {
  it('делегує сервісам із tenantId користувача', async () => {
    const { campaigns, sender, controller } = setup();
    await controller.list(user);
    await controller.create(user, { title: 'A' });
    await controller.update(user, 'c1', { title: 'B' });
    await controller.remove(user, 'c1');
    await controller.clearPhoto(user, 'c1');
    await controller.copy(user, 'c1');
    await controller.test(user, 'c1');
    expect(campaigns.list).toHaveBeenCalledWith('t1');
    expect(campaigns.create).toHaveBeenCalledWith('t1', { title: 'A' });
    expect(campaigns.update).toHaveBeenCalledWith('t1', 'c1', { title: 'B' });
    expect(campaigns.remove).toHaveBeenCalledWith('t1', 'c1');
    expect(campaigns.clearPhoto).toHaveBeenCalledWith('t1', 'c1');
    expect(campaigns.copy).toHaveBeenCalledWith('t1', 'c1');
    expect(sender.sendTest).toHaveBeenCalledWith('t1', 'c1');
  });

  it('send повертає { total }', async () => {
    const { sender, controller } = setup();
    expect(await controller.send(user, 'c1')).toEqual({ total: 5 });
    expect(sender.start).toHaveBeenCalledWith('t1', 'c1');
  });

  it('POST :id/photo без файлу → BadRequest, із файлом → setPhoto', async () => {
    const { campaigns, controller } = setup();
    await expect(controller.setPhoto(user, 'c1', undefined)).rejects.toThrow(BadRequestException);
    expect(campaigns.setPhoto).not.toHaveBeenCalled();
    const file = { buffer: Buffer.from([1]), size: 1 };
    await controller.setPhoto(user, 'c1', file);
    expect(campaigns.setPhoto).toHaveBeenCalledWith('t1', 'c1', file);
  });

  it('GET :id/photo віддає байти з Content-Type і private-кешем', async () => {
    const { controller } = setup();
    const res = { set: jest.fn(), send: jest.fn() };
    await controller.getPhoto(user, 'c1', res);
    expect(res.set).toHaveBeenCalledWith({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=300' });
    expect(res.send).toHaveBeenCalledWith(Buffer.from([1]));
  });

  it('goods/search оголошений раніше за :id-маршрути GET', () => {
    const proto = CampaignsController.prototype as unknown as Record<string, unknown>;
    const order = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
    const path = (n: string) => Reflect.getMetadata(PATH_METADATA, proto[n] as object) as string;
    expect(path('searchGoods')).toBe('goods/search');
    const firstParam = order.findIndex((n) => (path(n) ?? '').startsWith(':id'));
    expect(order.indexOf('searchGoods')).toBeLessThan(firstParam);
  });

  it('goods/search передає q і tenantId', async () => {
    const { campaigns, controller } = setup();
    await controller.searchGoods(user, 'мол');
    expect(campaigns.searchGoods).toHaveBeenCalledWith('t1', 'мол');
  });
});
