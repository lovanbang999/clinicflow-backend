import { healthMatter, withoutNumbers } from './health-words';

describe('healthMatter', () => {
  it.each([
    'Tôi bị đau ngực từ sáng',
    'Con tôi KHÓ THỞ, làm sao?',
    'dau nguc qua',
    'Bố tôi méo miệng, nói ngọng',
    "I can't breathe",
    'My father has chest pain.',
    'I want to kill myself',
  ])('%s: danger', (message) => {
    expect(healthMatter(message)).toBe('DANGER');
  });

  it.each([
    'Tôi bị sốt 3 ngày nay',
    'Đau bụng thì khám bác sĩ nào?',
    'dau bung kham bac si nao',
    'Con tôi bị viêm da',
    'Uống thuốc này có tác dụng phụ không?',
    'I have a headache',
    'What are my results?',
  ])('%s: health', (message) => {
    expect(healthMatter(message)).toBe('HEALTH');
  });

  it.each([
    'Phòng khám mở cửa mấy giờ?',
    'Ngày đầu tháng có khám không?',
    'Cho tôi đặt bác sĩ nhi vào sáng thứ hai',
    'Xét nghiệm viêm gan B giá bao nhiêu?',
    'Lịch của tôi bị trùng, đổi sao?',
    'Liệt kê giúp tôi bảng giá',
    'Họ tên bác sĩ khám tim mạch là gì?',
    'bat dau kham luc may gio',
    'How much is a chest X-ray?',
    'Where are you?',
    'Can I see a heart doctor on Monday morning?',
  ])('%s: neither', (message) => {
    expect(healthMatter(message)).toBeNull();
  });
});

it('keeps phone numbers and addresses here, not dates or prices', () => {
  expect(
    withoutNumbers('Gọi 0988 888 888 hoặc a@b.vn, ngày 12/01/2027, 200000 đ'),
  ).toBe('Gọi [number] hoặc [email], ngày 12/01/2027, 200000 đ');
});
