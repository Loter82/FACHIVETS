import { returnDocPredicateSql, saleDocFastPredicateSql } from './doc-sql';
import { docTypeLabel } from './doc-types';

describe('швидкий предикат продажу для перебудови фактів', () => {
  const p = saleDocFastPredicateSql('d', 'ten', 'src');

  it('шукає парну накладну одним зіставленням, а не підзапитом на кожен рядок', () => {
    expect(p.sql).not.toMatch(/EXISTS/i);
    expect(p.sql.match(/IN \(\s*SELECT/g)).toHaveLength(2);
    // Підзапити не залежать від поточного рядка, інакше Postgres знов рахує їх на кожен чек.
    expect(p.sql).not.toMatch(/= d\."(tenantId|dataSourceId)"/);
  });

  it('передає орендаря й джерело параметрами', () => {
    expect(p.values.filter((v) => v === 'ten').length).toBeGreaterThanOrEqual(2);
    expect(p.values.filter((v) => v === 'src').length).toBeGreaterThanOrEqual(2);
  });

  it('лишає ту саму умову дубля: збіг treeId (не порожнього) або transactId', () => {
    expect(p.sql).toContain('d."treeId" IS NOT NULL');
    expect(p.sql).toContain(`d."treeId" <> ''`);
    expect(p.sql).toContain('d."transactId" IS NOT NULL');
    // NULL у підзапиті зробив би NOT IN невизначеним і прибрав би чеки без пари.
    expect(p.sql).toContain('sib."treeId" IS NOT NULL');
    expect(p.sql).toContain('sib."transactId" IS NOT NULL');
  });
});

describe('повернення від покупця', () => {
  it('це проведені документи типів 6 і 11', () => {
    expect(returnDocPredicateSql('d').sql).toBe('(d."state" = 0 AND d."docType" IN (6, 11))');
  });

  it('тип 6 підписаний як повернення від клієнта', () => {
    expect(docTypeLabel(6)).toBe('Повернення від клієнта');
  });
});
