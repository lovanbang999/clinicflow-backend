import { createHash, randomUUID } from 'crypto';
import { Refusal, State } from './state';

const refuse = (errors: Record<string, string[]>, status = 422): never => {
  throw new Refusal(status, { danh_sach_cac_loi: errors });
};

const REQUIRED = [
  'loai_don_thuoc',
  'ho_ten_benh_nhan',
  'ngay_sinh_benh_nhan',
  'gioi_tinh',
  'dia_chi',
  'chan_doan',
  'hinh_thuc_dieu_tri',
  'thong_tin_don_thuoc',
  'loi_dan',
  'ngay_gio_ke_don',
];

type Body = Record<string, unknown>;

/**
 * Stands for the national prescription system, with the addresses and fields of
 * decision 808/QD-BYT. Any password is accepted, except an empty one.
 */
export function prescriptions(
  state: State,
  path: string,
  body: Body,
  token: string | undefined,
): object {
  const text = (key: string) => String((body[key] as string) ?? '').trim();
  const clinic = text('ma_lien_thong_co_so_kham_chua_benh');
  const doctor = text('ma_lien_thong_bac_si');
  const give = (owner: string) => {
    const given = randomUUID();
    state.tokens[given] = owner;
    return { token: given, token_type: 'bearer' };
  };
  const owner = state.tokens[token ?? ''];
  const needs = (kind: string) => {
    if (!owner?.startsWith(kind)) {
      refuse({ token: ['Phiên đăng nhập không hợp lệ hoặc đã hết hạn'] }, 401);
    }
  };

  switch (path) {
    case '/api/auth/dang-nhap-co-so-kham-chua-benh':
      if (!clinic || !text('password')) {
        refuse({ password: ['Mã liên thông hoặc mật khẩu không đúng'] });
      }
      return give(`clinic:${clinic}`);
    case '/api/auth/dang-nhap-bac-si':
      if (!state.doctors.includes(`${clinic}:${doctor}`)) {
        refuse({
          ma_lien_thong_bac_si: ['Bác sĩ chưa được thêm vào cơ sở này'],
        });
      }
      if (!text('password')) refuse({ password: ['Mật khẩu không đúng'] });
      return give(`doctor:${doctor}`);
    case '/api/v1/them-bac-si': {
      needs('clinic:');
      if (!doctor) refuse({ ma_lien_thong_bac_si: ['Thiếu mã bác sĩ'] });
      const added = `${owner.slice('clinic:'.length)}:${doctor}`;
      if (!state.doctors.includes(added)) state.doctors.push(added);
      return { message: 'Thêm bác sĩ thành công' };
    }
    case '/api/v1/gui-don-thuoc': {
      needs('doctor:');
      const missing = REQUIRED.filter(
        (key) => !body[key] || (Array.isArray(body[key]) && !body[key].length),
      );
      if (missing.length) {
        refuse(
          Object.fromEntries(
            missing.map((key) => [key, [`Trường ${key} là bắt buộc`]]),
          ),
        );
      }
      const code = text('ma_don_thuoc');
      if (!/^[a-z0-9]{12}-[cnhy]$/i.test(code)) {
        refuse({ ma_don_thuoc: ['Mã đơn thuốc không đúng định dạng'] });
      }
      const content = createHash('sha256')
        .update(JSON.stringify(body))
        .digest('hex');
      const before = state.prescriptions[code];
      if (before && before !== content) {
        refuse({ ma_don_thuoc: ['Mã đơn thuốc đã được dùng cho đơn khác'] });
      }
      state.prescriptions[code] = content;
      return { message: 'Gửi đơn thuốc thành công' };
    }
    default:
      throw new Refusal(404, { message: 'Không tìm thấy' });
  }
}
