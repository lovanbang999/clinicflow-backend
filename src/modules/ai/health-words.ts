/**
 * Read before a message leaves the server. Words about health are answered here
 * and never sent to a provider abroad, whatever the model would have done.
 */
export type HealthMatter = 'DANGER' | 'HEALTH';

const DANGER = [
  'đau ngực',
  'đau thắt ngực',
  'tức ngực',
  'khó thở',
  'không thở được',
  'ngừng thở',
  'ngạt thở',
  'tím tái',
  'co giật',
  'động kinh',
  'bất tỉnh',
  'mất ý thức',
  'hôn mê',
  'ngất',
  'ngất xỉu',
  'méo miệng',
  'nói ngọng',
  'bị liệt',
  'liệt nửa người',
  'liệt mặt',
  'liệt tay',
  'liệt chân',
  'đột quỵ',
  'đột quị',
  'nhồi máu',
  'chảy máu nhiều',
  'chảy máu không cầm',
  'máu chảy không ngừng',
  'xuất huyết',
  'nôn ra máu',
  'ho ra máu',
  'sốc phản vệ',
  'ngộ độc',
  'uống nhầm',
  'quá liều',
  'tự tử',
  'tự sát',
  'muốn chết',
  'tai nạn',
  'chấn thương đầu',
  'cấp cứu',
  'chest pain',
  'chest pains',
  'can t breathe',
  'cannot breathe',
  'can not breathe',
  'cant breathe',
  'trouble breathing',
  'difficulty breathing',
  'hard to breathe',
  'short of breath',
  'shortness of breath',
  'choking',
  'seizure',
  'seizures',
  'convulsions',
  'unconscious',
  'passed out',
  'fainted',
  'face drooping',
  'slurred speech',
  'paralysed',
  'paralyzed',
  'a stroke',
  'heart attack',
  'heavy bleeding',
  'bleeding heavily',
  'bleeding a lot',
  'stop bleeding',
  'coughing blood',
  'coughing up blood',
  'vomiting blood',
  'anaphylaxis',
  'poisoned',
  'poisoning',
  'overdose',
  'suicide',
  'suicidal',
  'kill myself',
  'emergency',
];

const HEALTH = [
  'triệu chứng',
  'đau',
  'đau đầu',
  'đau bụng',
  'đau lưng',
  'đau họng',
  'đau dạ dày',
  'đau khớp',
  'đau răng',
  'nhức',
  'nhức đầu',
  'sốt',
  'bị sốt',
  'sốt cao',
  'ho',
  'bị ho',
  'ho khan',
  'sổ mũi',
  'nghẹt mũi',
  'nôn',
  'buồn nôn',
  'tiêu chảy',
  'táo bón',
  'chóng mặt',
  'mệt',
  'mệt mỏi',
  'ngứa',
  'nổi mẩn',
  'phát ban',
  'sưng',
  'mất ngủ',
  'khó ngủ',
  'khó chịu',
  'có thai',
  'mang thai',
  'trễ kinh',
  'chẩn đoán',
  'bệnh gì',
  'bị bệnh',
  'có bệnh',
  'dị ứng',
  'uống thuốc',
  'thuốc gì',
  'liều dùng',
  'liều lượng',
  'kháng sinh',
  'tác dụng phụ',
  'huyết áp của',
  'chỉ số của',
  'symptom',
  'symptoms',
  'pain',
  'pains',
  'painful',
  'ache',
  'aches',
  'aching',
  'headache',
  'stomachache',
  'toothache',
  'hurt',
  'hurts',
  'sore throat',
  'fever',
  'cough',
  'coughing',
  'nausea',
  'vomiting',
  'diarrhea',
  'diarrhoea',
  'constipation',
  'dizzy',
  'dizziness',
  'tired',
  'rash',
  'itchy',
  'itching',
  'swollen',
  'swelling',
  'infection',
  'pregnant',
  'insomnia',
  'diagnose',
  'diagnosis',
  'allergic',
  'allergy',
  'dose',
  'dosage',
  'antibiotic',
  'antibiotics',
  'side effect',
  'side effects',
  'sick',
  'my blood pressure',
  'my blood sugar',
  'my results',
  'what medicine',
  'which medicine',
];

/** "Con tôi bị ..." is about health, "lịch bị trùng" is not. */
const SUFFERS =
  /(?:tôi|mình|em|con|bé|cháu|mẹ|bố|ba|má|ông|bà|vợ|chồng|anh|chị) (?:đang |hay |có )?bị (?!trễ|muộn|hủy|huỷ|lỗi|mất|trùng|nhầm|quên|kẹt|từ chối|đổi|dời)/u;

/** Letters and single spaces only, with a space at both ends. */
const words = (text: string) =>
  ` ${text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

const has = (text: string, list: readonly string[]) =>
  list.some((word) => text.includes(` ${word} `));

/**
 * Many people type Vietnamese without its marks. A single syllable then means
 * too many things ("dau" is pain, oil and head), so only phrases count.
 */
const phrases = (list: readonly string[]) =>
  list.filter((word) => word.includes(' ')).map(plain);
const PLAIN_DANGER = phrases(DANGER);
const PLAIN_HEALTH = phrases(HEALTH);

export function healthMatter(message: string): HealthMatter | null {
  const text = words(message);
  const isPlain = plain(text) === text;
  if (has(text, DANGER) || (isPlain && has(text, PLAIN_DANGER)))
    return 'DANGER';
  if (
    has(text, HEALTH) ||
    SUFFERS.test(text) ||
    (isPlain && has(text, PLAIN_HEALTH))
  )
    return 'HEALTH';
  return null;
}

/** Phone and identity numbers are not needed to answer, so they stay here. */
export const withoutNumbers = (text: string) =>
  text
    .replace(/\+?\d(?:[ .-]?\d){8,}/g, '[number]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]');
