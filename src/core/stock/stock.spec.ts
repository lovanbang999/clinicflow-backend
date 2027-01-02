import { pickBatches } from './stock';

const batch = (id: string, quantity: number, expiry: string | null) => ({
  id,
  quantity,
  expiry: expiry ? new Date(expiry) : null,
});

describe('pickBatches', () => {
  const shelf = [
    batch('late', 50, '2028-01-01'),
    batch('soon', 6, '2027-02-01'),
    batch('undated', 2, null),
  ];

  it('empties the batch that expires first before it opens the next', () => {
    expect(pickBatches(shelf, 10)).toEqual([
      { batchId: 'undated', quantity: 2 },
      { batchId: 'soon', quantity: 6 },
      { batchId: 'late', quantity: 2 },
    ]);
  });

  it('gives nothing at all when there is not enough', () => {
    expect(pickBatches(shelf, 59)).toBeNull();
    expect(pickBatches([], 1)).toBeNull();
  });

  it('takes exactly what is there', () => {
    expect(
      pickBatches(shelf, 58)?.reduce((sum, p) => sum + p.quantity, 0),
    ).toBe(58);
  });

  it('skips an empty batch', () => {
    expect(
      pickBatches([batch('empty', 0, '2027-01-01'), batch('full', 5, null)], 5),
    ).toEqual([{ batchId: 'full', quantity: 5 }]);
  });
});
