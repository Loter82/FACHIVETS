import { returnDocPredicateSql } from './doc-sql';
import { docTypeLabel } from './doc-types';

describe('повернення від покупця', () => {
  it('це проведені документи типів 6 і 11', () => {
    expect(returnDocPredicateSql('d').sql).toBe('(d."state" = 0 AND d."docType" IN (6, 11))');
  });

  it('тип 6 підписаний як повернення від клієнта', () => {
    expect(docTypeLabel(6)).toBe('Повернення від клієнта');
  });
});
