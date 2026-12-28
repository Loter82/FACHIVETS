import { mapSettlement } from './unipro-mapper';

const ctx = { tenantId: 't1', dataSourceId: 'd1' };

describe('mapSettlement', () => {
  it('мапить рядок журналу розрахунків', () => {
    const at = new Date('2026-12-27T13:06:54Z');
    const out = mapSettlement(ctx, {
      fId: 92100n,
      fContractId: 18n,
      fTransactId: 99421n,
      fEntId: 1,
      fPartId: 18n,
      fDocId: 99421n,
      fSign: -1,
      fSum: 265,
      fDateTime: at,
      fOperType: 2,
      fStoreId: 1,
    });
    expect(out).toEqual({
      tenantId: 't1',
      dataSourceId: 'd1',
      externalId: 92100n,
      contractId: 18,
      transactId: 99421n,
      partnerId: 18,
      docId: 99421n,
      sign: -1,
      sum: 265,
      dateTime: at,
      operType: 2,
      storeId: 1,
      entId: 1,
    });
  });

  it('порожня сума дає 0, відсутній договір дає null', () => {
    const out = mapSettlement(ctx, {
      fId: 1,
      fPartId: 5,
      fDocId: 7,
      fSign: 1,
      fSum: null,
      fDateTime: new Date('2026-01-01T00:00:00Z'),
      fOperType: 4,
    });
    expect(out.sum).toBe(0);
    expect(out.contractId).toBeNull();
    expect(out.storeId).toBeNull();
  });
});
