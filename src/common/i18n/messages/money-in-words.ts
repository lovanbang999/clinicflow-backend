import type { Locale } from '../locale';

const VI_DIGITS = [
  'không',
  'một',
  'hai',
  'ba',
  'bốn',
  'năm',
  'sáu',
  'bảy',
  'tám',
  'chín',
];

function viTriple(n: number, isFirst: boolean): string {
  const [hundreds, tens, ones] = [
    Math.floor(n / 100),
    Math.floor(n / 10) % 10,
    n % 10,
  ];
  const words: string[] = [];
  if (hundreds > 0 || !isFirst) words.push(VI_DIGITS[hundreds], 'trăm');
  if (tens > 1) words.push(VI_DIGITS[tens], 'mươi');
  else if (tens === 1) words.push('mười');
  else if (ones > 0 && words.length > 0) words.push('linh');
  if (ones > 0) {
    if (ones === 1 && tens > 1) words.push('mốt');
    else if (ones === 5 && tens > 0) words.push('lăm');
    else words.push(VI_DIGITS[ones]);
  }
  return words.join(' ');
}

const EN_SMALL =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const EN_TENS =
  '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

function enTriple(n: number): string {
  const rest = n % 100;
  const small =
    rest < 20
      ? rest > 0
        ? EN_SMALL[rest]
        : ''
      : EN_TENS[Math.floor(rest / 10)] +
        (rest % 10 ? `-${EN_SMALL[rest % 10]}` : '');
  const hundreds = Math.floor(n / 100);
  return [hundreds ? `${EN_SMALL[hundreds]} hundred` : '', small]
    .filter(Boolean)
    .join(' ');
}

const SCALES = {
  vi: ['', 'nghìn', 'triệu', 'tỷ'],
  en: ['', 'thousand', 'million', 'billion'],
};
const CURRENCY = { vi: 'đồng', en: 'dong' };

/** A receipt says the amount in words too, so nobody can add a digit. */
export function moneyInWords(locale: Locale, amount: number): string {
  const groups: number[] = [];
  for (let rest = Math.abs(amount); rest > 0; rest = Math.floor(rest / 1000)) {
    groups.push(rest % 1000);
  }
  const words = groups
    .map((group, i) => {
      if (group === 0) return '';
      const isFirst = i === groups.length - 1;
      const text = locale === 'vi' ? viTriple(group, isFirst) : enTriple(group);
      return `${text} ${SCALES[locale][i]}`.trim();
    })
    .reverse()
    .filter(Boolean);
  const text = words.join(' ') || (locale === 'vi' ? VI_DIGITS[0] : 'zero');
  return `${text[0].toUpperCase()}${text.slice(1)} ${CURRENCY[locale]}`;
}
