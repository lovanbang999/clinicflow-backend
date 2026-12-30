import { moneyInWords } from './money-in-words';

describe('moneyInWords', () => {
  it.each([
    [0, 'Không đồng'],
    [15_000, 'Mười lăm nghìn đồng'],
    [205_000, 'Hai trăm linh năm nghìn đồng'],
    [1_021_500, 'Một triệu không trăm hai mươi mốt nghìn năm trăm đồng'],
    [2_000_000, 'Hai triệu đồng'],
  ])('says %d in Vietnamese', (amount, words) => {
    expect(moneyInWords('vi', amount)).toBe(words);
  });

  it.each([
    [15_000, 'Fifteen thousand dong'],
    [1_021_500, 'One million twenty-one thousand five hundred dong'],
  ])('says %d in English', (amount, words) => {
    expect(moneyInWords('en', amount)).toBe(words);
  });
});
