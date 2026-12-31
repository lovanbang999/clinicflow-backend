import {
  SentPrescription,
  toNationalPrescription,
} from './prescription.handler';

const prescription = (patient: object = {}, record: object = {}) =>
  ({
    code: '00001abcdefg-C',
    signedAt: new Date('2027-04-02T01:05:00Z'),
    weightKg: null,
    accompaniedBy: null,
    notes: null,
    items: [
      {
        medicineName: 'Paracetamol 500mg',
        dosage: '1 viên',
        frequency: '',
        frequencyCode: 'TWICE_DAILY',
        routeCode: 'ORAL',
        durationDays: 5,
        instructions: null,
        unit: 'viên',
        quantity: 10,
        medicine: null,
      },
    ],
    record: {
      diagnosisCode: 'J06',
      diagnosisName: 'Nhiễm khuẩn hô hấp trên',
      secondaryDiagnoses: [{ code: 'I10', name: 'Tăng huyết áp' }],
      advice: null,
      followUpDate: new Date('2027-04-09'),
      ...record,
      visit: {
        visitDate: new Date('2027-04-02'),
        patientProfile: {
          fullName: 'Trần Văn Mẫu',
          dateOfBirth: new Date('1980-03-09'),
          gender: 'FEMALE',
          address: null,
          nationalId: null,
          phone: null,
          ...patient,
        },
      },
    },
  }) as unknown as SentPrescription;

describe('toNationalPrescription', () => {
  it('uses the dates, codes and numbers of the national system', () => {
    expect(toNationalPrescription(prescription())).toMatchObject({
      loai_don_thuoc: 'c',
      ma_don_thuoc: '00001abcdefg-C',
      ngay_sinh_benh_nhan: '09/03/1980',
      gioi_tinh: 3,
      ngay_tai_kham: '7',
      // In the clinic, not in London
      ngay_gio_ke_don: '2027-04-02 08:05:00',
      chan_doan: [
        { ma_chan_doan: 'J06', ten_chan_doan: 'Nhiễm khuẩn hô hấp trên' },
        { ma_chan_doan: 'I10' },
      ],
      thong_tin_don_thuoc: [
        { ten_thuoc: 'Paracetamol 500mg', don_vi_tinh: 'viên', so_luong: 10 },
      ],
    });
  });

  it('has words for the fields that may not be empty', () => {
    const { dia_chi, loi_dan, thong_tin_don_thuoc } =
      toNationalPrescription(prescription());
    expect(dia_chi).toBeTruthy();
    expect(loi_dan).toBeTruthy();
    expect(thong_tin_don_thuoc[0].cach_dung).toBeTruthy();
  });

  it('leaves out a day to come back that is not planned', () => {
    expect(
      toNationalPrescription(prescription({}, { followUpDate: null }))
        .ngay_tai_kham,
    ).toBeUndefined();
  });
});
