import 'dotenv/config';
import {
  PrismaClient,
  Prisma,
  AccountType,
  StaffRole,
  FamilyLinkStatus,
  Gender,
  DayOfWeek,
  RoomType,
  ServiceCategoryType,
  PerformerType,
  ExamFormType,
  LabFormType,
  MedicineKind,
  ScheduleSlotStatus,
  Service,
  Category,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { LICENSED_ROLES } from '../src/common/permissions/permissions';
import { createPgAdapter } from '../src/core/database/prisma/pg-adapter';
import { addBatches, addReference } from './reference';
import { addTranslations } from './translations';
import * as fs from 'fs';
import * as path from 'path';
import Redis from 'ioredis';

// ============================================
// CONFIG & CLIENT
// ============================================
const prisma = new PrismaClient({ adapter: createPgAdapter() });

// ============================================
// SHARED HELPERS
// ============================================
const PATIENT_CODE_PREFIX = `BN-${new Date().getFullYear()}-`;
let lastPatientNumber = 0;
function generatePatientCode(): string {
  lastPatientNumber++;
  return `${PATIENT_CODE_PREFIX}${String(lastPatientNumber).padStart(4, '0')}`;
}

const hashPassword = async (password: string) => {
  return await bcrypt.hash(password, 10);
};

interface Icd10Item {
  code: string;
  name: string;
}

interface ProviderSeed {
  email: string;
  fullName: string;
  phone: string;
  role: StaffRole;
  gender: Gender;
  specialties: string[];
  qualifications: string[];
  experience: number;
  consultationFee: number;
  bio: string;
  specializationCategories?: string[];
}

interface CrawledMedicine {
  code: string;
  brandName?: string | null;
  genericName?: string | null;
  concentration?: string | null;
  dosageForm?: string | null;
  defaultUnit?: string | null;
  defaultPrice?: number | null;
  notes?: string | null;
  imageUrl?: string | null;
  sourceUrl?: string | null;
  sourceSite?: string | null;
  registrationNumber?: string | null;
  ingredients?: string | null;
  sideEffects?: string | null;
  warnings?: string | null;
  manufacturerBrand?: string | null;
  country?: string | null;
  imagePath?: string | null;
  usage?: string | null;
  uses?: string | null;
}

// ============================================
// SEED DATA CONSTANTS
// ============================================

const ROOMS = [
  {
    name: 'Phòng khám 101',
    type: RoomType.CONSULTATION,
    floor: '1',
    capacity: 1,
  },
  {
    name: 'Phòng khám 102',
    type: RoomType.CONSULTATION,
    floor: '1',
    capacity: 1,
  },
  {
    name: 'Phòng khám 103',
    type: RoomType.CONSULTATION,
    floor: '1',
    capacity: 1,
  },
  {
    name: 'Phòng khám 201',
    type: RoomType.CONSULTATION,
    floor: '2',
    capacity: 1,
  },
  {
    name: 'Phòng khám 202',
    type: RoomType.CONSULTATION,
    floor: '2',
    capacity: 1,
  },
  {
    name: 'Phòng khám 203',
    type: RoomType.CONSULTATION,
    floor: '2',
    capacity: 1,
  },
  {
    name: 'Phòng siêu âm 1',
    type: RoomType.ULTRASOUND,
    floor: '1',
    capacity: 2,
  },
  {
    name: 'Phòng siêu âm 2',
    type: RoomType.ULTRASOUND,
    floor: '2',
    capacity: 2,
  },
  { name: 'Phòng xét nghiệm', type: RoomType.LAB, floor: '1', capacity: 5 },
  {
    name: 'Phòng thủ thuật',
    type: RoomType.PROCEDURE,
    floor: '2',
    capacity: 2,
  },
  {
    name: 'Phòng chờ tầng 1',
    type: RoomType.WAITING,
    floor: '1',
    capacity: 20,
  },
  {
    name: 'Phòng chờ tầng 2',
    type: RoomType.WAITING,
    floor: '2',
    capacity: 20,
  },
];

const CATEGORIES = [
  {
    code: 'CAT_NOIKHOA',
    name: 'Nội khoa',
    description: 'Khám nội khoa chung',
    type: ServiceCategoryType.EXAMINATION,
  },
  {
    code: 'CAT_XETNGHIEM',
    name: 'Xét nghiệm (Lab)',
    description: 'Xét nghiệm cận lâm sàng',
    type: ServiceCategoryType.LAB,
  },
  {
    code: 'CAT_CDHA',
    name: 'Chẩn đoán hình ảnh',
    description: 'Siêu âm, X-Quang',
    type: ServiceCategoryType.IMAGING,
  },
  {
    code: 'CAT_NHIKHOA',
    name: 'Nhi khoa',
    description: 'Khám và điều trị cho trẻ em',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_SANPHUKHOA',
    name: 'Sản phụ khoa',
    description: 'Chăm sóc sức khỏe phụ nữ và thai sản',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_CHINHHINH',
    name: 'Chấn thương chỉnh hình',
    description: 'Cơ xương khớp',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_TAMLY',
    name: 'Tâm lý',
    description: 'Tư vấn sức khỏe tâm thần',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_TMH',
    name: 'Tai Mũi Họng',
    description: 'Khám chuyên khoa TMH',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_DALIEU',
    name: 'Da liễu',
    description: 'Khám và điều trị bệnh ngoài da',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_NHAKHOA',
    name: 'Nha khoa',
    description: 'Răng Hàm Mặt',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_NHANKHOA',
    name: 'Nhãn khoa',
    description: 'Khám mắt',
    type: ServiceCategoryType.SPECIALIST,
  },
  {
    code: 'CAT_THANKINH',
    name: 'Thần kinh',
    description: 'Chẩn đoán và điều trị bệnh lý thần kinh',
    type: ServiceCategoryType.SPECIALIST,
  },
];

const DOCTORS = [
  {
    email: 'bs.nguyenvana@clinic.com',
    fullName: 'BS. Nguyễn Văn An',
    phone: '0901111111',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Nội khoa', 'Khám sức khỏe tổng quát'],
    qualifications: ['Bác sĩ CK1', 'Thạc sĩ Y khoa'],
    experience: 15,
    consultationFee: 300000,
    bio: 'Bác sĩ có 15 năm kinh nghiệm trong lĩnh vực nội tổng quát, tận tâm với bệnh nhân.',
  },
  {
    email: 'bs.lethib@clinic.com',
    fullName: 'BS. Lê Thị Bình',
    phone: '0902222222',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Nội khoa', 'Tim mạch'],
    qualifications: ['Bác sĩ CK2', 'Tiến sĩ Y khoa'],
    experience: 12,
    consultationFee: 300000,
    bio: 'Chuyên gia tim mạch với 12 năm kinh nghiệm, từng tu nghiệp tại Nhật Bản.',
  },
  {
    email: 'bs.hoangquy@clinic.com',
    fullName: 'BS. Hoàng Quý',
    phone: '0903333444',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Chấn thương chỉnh hình', 'Cơ xương khớp'],
    qualifications: ['Bác sĩ CK2'],
    experience: 20,
    consultationFee: 400000,
    bio: 'Chuyên gia đầu ngành về chấn thương chỉnh hình với hơn 20 năm kinh nghiệm phẫu thuật.',
  },
  {
    email: 'bs.minhthu@clinic.com',
    fullName: 'BS. Đặng Minh Thư',
    phone: '0904444555',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Nhi khoa'],
    qualifications: ['Thạc sĩ Nhi khoa'],
    experience: 8,
    consultationFee: 250000,
    bio: 'Bác sĩ Nhi khoa tận tâm, yêu trẻ, có kinh nghiệm xử lý các bệnh lý nhi khoa phổ biến.',
  },
  {
    email: 'bs.quanghuy@clinic.com',
    fullName: 'BS. Trần Quang Huy',
    phone: '0905555666',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Tâm lý lâm sàng', 'Sức khỏe tâm thần'],
    qualifications: ['Tiến sĩ Tâm lý'],
    experience: 15,
    consultationFee: 500000,
    bio: 'Chuyên gia tư vấn tâm lý, hỗ trợ điều trị trầm cảm, lo âu và các rối loạn tâm thần.',
  },
  {
    email: 'bs.tuyetmai@clinic.com',
    fullName: 'BS. Vương Tuyết Mai',
    phone: '0906666777',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Sản phụ khoa'],
    qualifications: ['Bác sĩ CK1'],
    experience: 10,
    consultationFee: 300000,
    bio: 'Chuyên khám thai định kỳ, tư vấn sức khỏe sinh sản và điều trị phụ khoa.',
  },
  {
    email: 'bs.giabao@clinic.com',
    fullName: 'BS. Phạm Gia Bảo',
    phone: '0907777888',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Tiêu hóa', 'Gan mật'],
    qualifications: ['Thạc sĩ Y khoa'],
    experience: 12,
    consultationFee: 250000,
    bio: 'Chuyên gia nội soi tiêu hóa, điều trị các bệnh lý dạ dày, đại tràng và gan mật.',
  },
  {
    email: 'bs.thanhha@clinic.com',
    fullName: 'BS. Nguyễn Thanh Hà',
    phone: '0908888999',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Nội tiết', 'Tiểu đường'],
    qualifications: ['Bác sĩ CK2'],
    experience: 18,
    consultationFee: 350000,
    bio: 'Chuyên điều trị tiểu đường, cường giáp và các rối loạn nội tiết phức tạp.',
  },
  {
    email: 'bs.huuphuoc@clinic.com',
    fullName: 'BS. Lê Hữu Phước',
    phone: '0909999000',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Tai Mũi Họng'],
    qualifications: ['Bác sĩ CK1'],
    experience: 9,
    consultationFee: 250000,
    bio: 'Bác sĩ chuyên khoa Tai Mũi Họng, giàu kinh nghiệm điều trị viêm xoang, viêm họng mãn tính.',
  },
  {
    email: 'bs.lananh@clinic.com',
    fullName: 'BS. Đỗ Lan Anh',
    phone: '0901112223',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Dị ứng', 'Miễn dịch lâm sàng'],
    qualifications: ['Thạc sĩ Y khoa'],
    experience: 7,
    consultationFee: 250000,
    bio: 'Chuyên điều trị các bệnh dị ứng, hen suyễn và các vấn đề miễn dịch hệ thống.',
  },
  {
    email: 'bs.minhquan@clinic.com',
    fullName: 'BS. Ngô Minh Quân',
    phone: '0902223334',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Thần kinh'],
    qualifications: ['Bác sĩ CK2'],
    experience: 22,
    consultationFee: 450000,
    bio: 'Chuyên gia thần kinh, điều trị đau đầu, mất ngủ, tiền đình và các bệnh lý não bộ.',
  },
  {
    email: 'bs.thuhuong@clinic.com',
    fullName: 'BS. Trịnh Thu Hương',
    phone: '0903334445',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Dinh dưỡng'],
    qualifications: ['Bác sĩ CK1'],
    experience: 6,
    consultationFee: 200000,
    bio: 'Tư vấn chế độ dinh dưỡng cho người bệnh, trẻ em và người muốn giảm cân khoa học.',
  },
  {
    email: 'bs.tiendung@clinic.com',
    fullName: 'BS. Bùi Tiến Dũng',
    phone: '0904445556',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Phục hồi chức năng'],
    qualifications: ['Thạc sĩ Phục hồi chức năng'],
    experience: 11,
    consultationFee: 250000,
    bio: 'Hỗ trợ bệnh nhân hồi phục sau phẫu thuật hoặc sau tai biến mạch máu não.',
  },
  {
    email: 'bs.thaonguyen@clinic.com',
    fullName: 'BS. Lê Thảo Nguyên',
    phone: '0905556667',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Hô hấp'],
    qualifications: ['Bác sĩ CK1'],
    experience: 13,
    consultationFee: 300000,
    bio: 'Chuyên điều trị các bệnh lý phổi, viêm phế quản và tắc nghẽn phổi mãn tính COPD.',
  },
  {
    email: 'bs.ngocmai@clinic.com',
    fullName: 'BS. Phan Ngọc Mai',
    phone: '0906667778',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Da liễu', 'Thẩm mỹ'],
    qualifications: ['Bác sĩ CK1'],
    experience: 9,
    consultationFee: 350000,
    bio: 'Chuyên da liễu và thẩm mỹ nội khoa, điều trị mụn, nám và trẻ hóa làn da.',
  },
  {
    email: 'bs.mylinh@clinic.com',
    fullName: 'BS. Trương Mỹ Linh',
    phone: '0907778889',
    role: StaffRole.DOCTOR,
    gender: Gender.FEMALE,
    specialties: ['Nhãn khoa'],
    qualifications: ['Bác sĩ CK1'],
    experience: 11,
    consultationFee: 250000,
    bio: 'Chuyên gia nhãn khoa, chuyên khám và điều trị các bệnh lý về mắt và tật khúc xạ.',
  },
  {
    email: 'bs.hoangnam@clinic.com',
    fullName: 'BS. Nguyễn Hoàng Nam',
    phone: '0908889990',
    role: StaffRole.DOCTOR,
    gender: Gender.MALE,
    specialties: ['Nha khoa'],
    qualifications: ['Bác sĩ CK1'],
    experience: 10,
    consultationFee: 300000,
    bio: 'Bác sĩ nha khoa giỏi, chuyên về phục hình răng và nha khoa thẩm mỹ.',
  },
];

const MEDICINES = [
  {
    code: 'MED-PARA-500',
    genericName: 'Paracetamol',
    brandName: 'Hapacol 500mg',
    concentration: '500mg',
    dosageForm: 'Viên nén',
    defaultUnit: 'viên',
    defaultPrice: 2000,
    stockQuantity: 1000,
  },
  {
    code: 'MED-AMOX-500',
    genericName: 'Amoxicillin',
    brandName: 'Amoxicillin 500mg',
    concentration: '500mg',
    dosageForm: 'Viên nang',
    defaultUnit: 'viên',
    defaultPrice: 3500,
    stockQuantity: 500,
  },
  {
    code: 'MED-IBU-400',
    genericName: 'Ibuprofen',
    brandName: 'Gofen 400',
    concentration: '400mg',
    dosageForm: 'Viên nang mềm',
    defaultUnit: 'viên',
    defaultPrice: 5000,
    stockQuantity: 300,
  },
  {
    code: 'MED-OME-20',
    genericName: 'Omeprazole',
    brandName: 'Losec',
    concentration: '20mg',
    dosageForm: 'Viên nang',
    defaultUnit: 'viên',
    defaultPrice: 8000,
    stockQuantity: 200,
  },
  {
    code: 'MED-MET-500',
    genericName: 'Metformin',
    brandName: 'Glucophage',
    concentration: '500mg',
    dosageForm: 'Viên nén',
    defaultUnit: 'viên',
    defaultPrice: 4500,
    stockQuantity: 600,
  },
  {
    code: 'MED-AML-5',
    genericName: 'Amlodipine',
    brandName: 'Amlor',
    concentration: '5mg',
    dosageForm: 'Viên nén',
    defaultUnit: 'viên',
    defaultPrice: 12000,
    stockQuantity: 400,
  },
  {
    code: 'MED-SAL-2',
    genericName: 'Salbutamol',
    brandName: 'Ventolin',
    concentration: '2mg',
    dosageForm: 'Viên nén',
    defaultUnit: 'viên',
    defaultPrice: 3000,
    stockQuantity: 250,
  },
];

const TECHNICIANS = [
  {
    email: 'ktv.phuong@clinic.com',
    fullName: 'KTV. Trần Thị Phương',
    phone: '0981111111',
    role: StaffRole.TECHNICIAN,
    gender: Gender.FEMALE,
    specialties: ['Xét nghiệm'],
    qualifications: ['Cử nhân Xét nghiệm'],
    experience: 6,
    consultationFee: 0,
    bio: 'Kỹ thuật viên xét nghiệm tận tâm, chính xác.',
    specializationCategories: ['Xét nghiệm (Lab)'],
  },
  {
    email: 'ktv.tuan@clinic.com',
    fullName: 'KTV. Lê Anh Tuấn',
    phone: '0982222222',
    role: StaffRole.TECHNICIAN,
    gender: Gender.MALE,
    specialties: ['Chẩn đoán hình ảnh'],
    qualifications: ['Cử nhân Chẩn đoán hình ảnh'],
    experience: 5,
    consultationFee: 0,
    bio: 'Kỹ thuật viên chuyên về Siêu âm và X-quang.',
    specializationCategories: ['Chẩn đoán hình ảnh'],
  },
];

const OTHER_STAFF = [
  {
    email: 'letan.huong@clinic.com',
    fullName: 'Nguyễn Thị Hương',
    phone: '0906666666',
    gender: Gender.FEMALE,
    // The front desk of a small clinic: one person books and collects
    roles: [StaffRole.RECEPTIONIST, StaffRole.CASHIER],
    password: 'receptionist123',
  },
  {
    email: 'letan.lan@clinic.com',
    fullName: 'Trần Thị Lan',
    phone: '0907777777',
    gender: Gender.FEMALE,
    roles: [StaffRole.RECEPTIONIST],
    password: 'receptionist123',
  },
  {
    email: 'thungan.ha@clinic.com',
    fullName: 'Phạm Thu Hà',
    phone: '0908888881',
    gender: Gender.FEMALE,
    roles: [StaffRole.CASHIER],
    password: 'cashier123',
  },
  {
    email: 'dd.ngan@clinic.com',
    fullName: 'ĐD. Võ Thị Ngân',
    phone: '0908888882',
    gender: Gender.FEMALE,
    roles: [StaffRole.NURSE],
    password: 'nurse123',
  },
  {
    email: 'ds.duc@clinic.com',
    fullName: 'DS. Đinh Minh Đức',
    phone: '0908888883',
    gender: Gender.MALE,
    roles: [StaffRole.PHARMACIST],
    password: 'pharmacist123',
  },
];

/** Besides seeing patients, this doctor answers for the clinic's medical work. */
const CLINICAL_LEAD_EMAIL = 'bs.lethib@clinic.com';

let lastLicense = 0;
/** What every staff account needs. They sign in with the part before the @. */
function staffAccount(email: string, roles: StaffRole[]) {
  const licensed = roles.some((role) => LICENSED_ROLES.includes(role));
  if (licensed) lastLicense++;
  return {
    accountType: AccountType.STAFF,
    username: email.split('@')[0],
    staffRoles: { create: roles.map((role) => ({ role })) },
    licenseNumber: licensed
      ? `${String(lastLicense).padStart(6, '0')}/MAU-GPHN`
      : null,
    licenseIssuedAt: licensed ? new Date('2024-01-15') : null,
    // Invented too: the code of a doctor on the national prescription system
    prescriberCode: roles.includes(StaffRole.DOCTOR)
      ? `MAU-${String(lastLicense).padStart(6, '0')}`
      : null,
  };
}

/** Two sign in with their phone. The others still have to confirm theirs. */
const PATIENTS = [
  {
    email: 'patient.khang@gmail.com',
    signsInByPhone: true,
    dateOfBirth: '1990-05-14',
    fullName: 'Nguyễn Tuấn Khang',
    phone: '0988888888',
    gender: Gender.MALE,
    bloodType: 'O+',
  },
  {
    email: 'patient.linh@gmail.com',
    signsInByPhone: true,
    dateOfBirth: '1988-10-02',
    fullName: 'Lê Thị Linh',
    phone: '0989999999',
    gender: Gender.FEMALE,
    bloodType: 'A+',
  },
  {
    email: 'patient.tuan@gmail.com',
    dateOfBirth: '1979-03-21',
    fullName: 'Trần Anh Tuấn',
    phone: '0981111111',
    gender: Gender.MALE,
    bloodType: 'B+',
  },
  {
    email: 'patient.mai@gmail.com',
    dateOfBirth: '1996-12-08',
    fullName: 'Phạm Thị Mai',
    phone: '0982222222',
    gender: Gender.FEMALE,
    bloodType: 'AB+',
  },
];

const RELATIVES = [
  {
    fullName: 'Trần Minh Khôi',
    dateOfBirth: '2018-06-15',
    gender: Gender.MALE,
    relation: 'CHILD',
    status: FamilyLinkStatus.VERIFIED,
  },
  {
    fullName: 'Nguyễn Thị Hoa',
    dateOfBirth: '1958-02-20',
    gender: Gender.FEMALE,
    relation: 'MOTHER',
    status: FamilyLinkStatus.WAITING,
  },
];

interface SeedImageManifest {
  avatarsByEmail?: Record<string, string>;
  serviceImagesByName?: Record<string, string>;
}

function loadSeedImageManifest(): SeedImageManifest {
  const manifestCandidates = [
    process.env.SEED_IMAGE_MANIFEST_PATH,
    path.resolve(
      __dirname,
      '../../script-upload-image/seed-image-manifest.json',
    ),
    path.resolve(
      process.cwd(),
      '../script-upload-image/seed-image-manifest.json',
    ),
  ].filter(Boolean) as string[];

  const manifestPath = manifestCandidates.find((candidate) =>
    fs.existsSync(candidate),
  );

  if (!manifestPath) return {};

  try {
    return JSON.parse(
      fs.readFileSync(manifestPath, 'utf8'),
    ) as SeedImageManifest;
  } catch (error) {
    console.warn(
      `  ⚠️ Could not read seed image manifest at ${manifestPath}:`,
      error instanceof Error ? error.message : String(error),
    );
    return {};
  }
}

const SEED_IMAGE_MANIFEST = loadSeedImageManifest();

const AVATAR_SEED_BASE_PATH = '/images/avatar-seed';
const AVATAR_BY_EMAIL: Record<string, string> = {
  'admin@clinic.com': `${AVATAR_SEED_BASE_PATH}/admin-quan-tri-vien-he-thong.webp`,
  'bs.nguyenvana@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-nguyen-van-an.webp`,
  'bs.lethib@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-le-thi-binh.webp`,
  'bs.hoangquy@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-hoang-quy.webp`,
  'bs.minhthu@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-dang-minh-thu.webp`,
  'bs.quanghuy@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-tran-quang-huy.webp`,
  'bs.tuyetmai@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-vuong-tuyet-mai.webp`,
  'bs.giabao@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-pham-gia-bao.webp`,
  'bs.thanhha@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-nguyen-thanh-ha.webp`,
  'bs.huuphuoc@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-le-huu-phuoc.webp`,
  'bs.lananh@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-do-lan-anh.webp`,
  'bs.minhquan@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-ngo-minh-quan.webp`,
  'bs.thuhuong@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-trinh-thu-huong.webp`,
  'bs.tiendung@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-bui-tien-dung.webp`,
  'bs.thaonguyen@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-le-thao-nguyen.webp`,
  'bs.ngocmai@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-phan-ngoc-mai.webp`,
  'bs.mylinh@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-truong-my-linh.webp`,
  'bs.hoangnam@clinic.com': `${AVATAR_SEED_BASE_PATH}/bs-nguyen-hoang-nam.webp`,
  'ktv.phuong@clinic.com': `${AVATAR_SEED_BASE_PATH}/ktv-tran-thi-phuong.webp`,
  'ktv.tuan@clinic.com': `${AVATAR_SEED_BASE_PATH}/ktv-le-anh-tuan.webp`,
  'letan.huong@clinic.com': `${AVATAR_SEED_BASE_PATH}/letan-nguyen-thi-huong.webp`,
  'letan.lan@clinic.com': `${AVATAR_SEED_BASE_PATH}/letan-tran-thi-lan.webp`,
  ...(SEED_IMAGE_MANIFEST.avatarsByEmail || {}),
};

const SERVICE_IMAGE_BASE_PATH = '/images/image-service';
const SERVICE_IMAGE_BY_NAME: Record<string, string> = {
  'Khám nội tổng quát': `${SERVICE_IMAGE_BASE_PATH}/kham-noi-tong-quat.webp`,
  'Khám tim mạch': `${SERVICE_IMAGE_BASE_PATH}/kham-tim-mach.webp`,
  'Khám nhi khoa': `${SERVICE_IMAGE_BASE_PATH}/kham-nhi-khoa.webp`,
  'Khám xương khớp': `${SERVICE_IMAGE_BASE_PATH}/kham-xuong-khop.webp`,
  'Khám sản phụ khoa': `${SERVICE_IMAGE_BASE_PATH}/kham-san-phu-khoa.webp`,
  'Khám tâm lý': `${SERVICE_IMAGE_BASE_PATH}/kham-tam-ly.webp`,
  'Khám mắt': `${SERVICE_IMAGE_BASE_PATH}/kham-mat.webp`,
  'Khám tai mũi họng': `${SERVICE_IMAGE_BASE_PATH}/kham-tai-mui-hong.webp`,
  'Khám da liễu': `${SERVICE_IMAGE_BASE_PATH}/kham-da-lieu.webp`,
  'Khám răng hàm mặt': `${SERVICE_IMAGE_BASE_PATH}/kham-rang-ham-mat.webp`,
  'Khám tiêu hóa': `${SERVICE_IMAGE_BASE_PATH}/kham-tieu-hoa.webp`,
  'Khám nội tiết': `${SERVICE_IMAGE_BASE_PATH}/kham-noi-tiet.webp`,
  'Khám thần kinh': `${SERVICE_IMAGE_BASE_PATH}/kham-than-kinh.webp`,
  'Tổng phân tích tế bào máu (CBC)': `${SERVICE_IMAGE_BASE_PATH}/tong-phan-tich-te-bao-mau-cbc.webp`,
  'Đường huyết đói (FBS)': `${SERVICE_IMAGE_BASE_PATH}/duong-huyet-doi-fbs.webp`,
  'Chức năng gan (AST, ALT, GGT)': `${SERVICE_IMAGE_BASE_PATH}/chuc-nang-gan-ast-alt-ggt.webp`,
  'Chức năng thận (Ure, Creatinin)': `${SERVICE_IMAGE_BASE_PATH}/chuc-nang-than-ure-creatinin.webp`,
  'Tổng phân tích nước tiểu (10 chỉ số)': `${SERVICE_IMAGE_BASE_PATH}/tong-phan-tich-nuoc-tieu-10-chi-so.webp`,
  'Siêu âm ổ bụng tổng quát': `${SERVICE_IMAGE_BASE_PATH}/sieu-am-o-bung-tong-quat.webp`,
  'Siêu âm tim Doppler': `${SERVICE_IMAGE_BASE_PATH}/sieu-am-tim-doppler.webp`,
  'X-quang ngực thẳng': `${SERVICE_IMAGE_BASE_PATH}/x-quang-nguc-thang.webp`,
  'Chụp CT-Scanner đầu': `${SERVICE_IMAGE_BASE_PATH}/chup-ct-scanner-dau.webp`,
  'Điện tâm đồ (ECG)': `${SERVICE_IMAGE_BASE_PATH}/dien-tam-do-ecg.webp`,
  'Nội soi dạ dày (không gây mê)': `${SERVICE_IMAGE_BASE_PATH}/noi-soi-da-day-khong-gay-me.webp`,
  'Đo chức năng hô hấp': `${SERVICE_IMAGE_BASE_PATH}/do-chuc-nang-ho-hap.webp`,
  'Đo loãng xương (DEXA)': `${SERVICE_IMAGE_BASE_PATH}/do-loang-xuong-dexa.webp`,
  'Dịch vụ kỹ thuật khác': `${SERVICE_IMAGE_BASE_PATH}/dich-vu-ky-thuat-khac.webp`,
  ...(SEED_IMAGE_MANIFEST.serviceImagesByName || {}),
};

// ============================================
// MAIN SEED FUNCTION
// ============================================
async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'The seed deletes all data first, so it does not run with NODE_ENV=production',
    );
  }

  console.log('🌱 Starting database seed v4.0 (Modular & Expanded)...');

  // Define static, deterministic IDs for key system accounts to prevent JWT/Session validation issues after seeds
  const STATIC_USER_IDS: Record<string, string> = {
    'admin@clinic.com': '2a0e4171-e9db-4841-9fb0-f1db89b14c33',
    'bs.nguyenvana@clinic.com': '7de3e5ae-1f16-408a-be27-6dcea0894eda',
    'letan.lan@clinic.com': 'e8a38ae9-4fe9-4e78-ba6d-4ee8b69324cc',
  };

  const STATIC_PATIENT_PROFILE_IDS: Record<string, string> = {
    'patient.khang@gmail.com': '55257d51-5ed0-496d-a499-6be692075cf7',
  };

  // 1. DELETE ALL DATA
  console.log('\n🗑️  Clearing existing data...');

  // One statement for every table, so the order of foreign keys does not matter.
  // _prisma_migrations stays: it records which migrations have run.
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`;
  const tableList = tables.map((t) => `"${t.tablename}"`).join(', ');
  // The access log refuses to be emptied; this is the one place that may do it
  await prisma.$transaction([
    prisma.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER append_only_truncate`,
    prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tableList} CASCADE`),
    prisma.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER append_only_truncate`,
  ]);

  // Clearing also removes the two rows the migrations wrote
  await prisma.systemConfig.createMany({
    data: ['flow.vitals', 'flow.approveResults'].map((key) => ({
      key,
      value: 'true',
      dataType: 'boolean',
      category: 'FLOW',
    })),
  });
  // Invented, and looks it: see section 1 of PLAN.md
  await prisma.systemConfig.createMany({
    data: Object.entries({
      name: 'Phòng khám đa khoa Seedwell',
      address: 'Số 1 đường Mẫu, phường Mẫu, TP. Hồ Chí Minh',
      phone: '028 0000 0000',
      email: 'lienhe@example.com',
      licenseNumber: '00000/HCM-GPHĐ',
      openTime: '07:30',
      closeTime: '17:00',
      openDays: Object.values(DayOfWeek),
    }).map(([key, value]) => ({
      key: `clinic.${key}`,
      value: typeof value === 'string' ? value : JSON.stringify(value),
      dataType: typeof value === 'string' ? 'string' : 'json',
      category: 'CLINIC',
    })),
  });
  console.log(`  ✅ Cleared ${tables.length} tables`);

  // 1.5. CLEAR REDIS CACHE
  console.log('\n🧹 Clearing Redis cache...');
  const redis = new Redis({
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD,
    db: parseInt(process.env.REDIS_DB || '0', 10),
    lazyConnect: true,
    // Without Redis there is no cache to clear: one try, then carry on
    retryStrategy: () => null,
  });
  redis.on('error', () => undefined); // reported below, by connect()
  try {
    await redis.connect();
    // Only this project's keys: other projects may use the same Redis
    const keys = await redis.keys('cache:*');
    if (keys.length) await redis.del(keys);
    console.log(`  ✅ ${keys.length} cached answers cleared`);
  } catch (error) {
    console.log(
      '  ⚠️ Could not clear Redis cache:',
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    redis.disconnect();
  }

  // 2. SEED ROOMS
  console.log('\n🏠 Creating rooms...');
  for (const room of ROOMS) {
    await prisma.room.create({ data: room });
  }
  console.log(`  ✅ Created ${ROOMS.length} rooms`);

  // 3. SEED CATEGORIES
  console.log('\n📁 Creating categories...');
  const categoryMap = new Map<string, string>();
  for (const cat of CATEGORIES) {
    const created = await prisma.category.create({ data: cat });
    categoryMap.set(cat.name, created.id);
  }
  console.log(`  ✅ Created ${CATEGORIES.length} categories`);

  // 4. SEED SERVICES
  console.log('\n🏥 Creating services...');
  const servicesData = [
    {
      name: 'Khám nội tổng quát',
      description: 'Khám sức khỏe định kỳ, tầm soát bệnh lý nội khoa',
      category: 'Nội khoa',
      price: 200000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.GENERAL,
    },
    {
      name: 'Khám tim mạch',
      description: 'Chuyên khoa tim mạch, huyết áp',
      category: 'Nội khoa',
      price: 300000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.CARDIOLOGY,
    },
    {
      name: 'Khám nhi khoa',
      description: 'Khám và tư vấn sức khỏe cho trẻ em',
      category: 'Nhi khoa',
      price: 250000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.GENERAL,
    },
    {
      name: 'Khám xương khớp',
      description: 'Chẩn đoán các bệnh lý cơ xương khớp',
      category: 'Chấn thương chỉnh hình',
      price: 400000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.ORTHOPEDIC,
    },
    {
      name: 'Khám sản phụ khoa',
      description: 'Khám thai, phụ khoa và tư vấn sức khỏe sinh sản',
      category: 'Sản phụ khoa',
      price: 300000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.GYNECOLOGY,
    },
    {
      name: 'Khám tâm lý',
      description: 'Tư vấn và trị liệu tâm lý',
      category: 'Tâm lý',
      price: 500000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.GENERAL,
    },
    {
      name: 'Khám mắt',
      description: 'Khám tật khúc xạ và các bệnh lý về mắt',
      category: 'Nhãn khoa',
      price: 200000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.EYE,
    },
    {
      name: 'Khám tai mũi họng',
      description: 'Nội soi và khám các bệnh lý TMH',
      category: 'Tai Mũi Họng',
      price: 200000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.ENT,
    },
    {
      name: 'Khám da liễu',
      description: 'Điều trị bệnh ngoài da và thẩm mỹ da',
      category: 'Da liễu',
      price: 350000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.DERMATOLOGY,
    },
    {
      name: 'Khám răng hàm mặt',
      description: 'Khám và điều trị các bệnh lý răng miệng',
      category: 'Nha khoa',
      price: 200000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.DENTAL,
    },
    {
      name: 'Khám tiêu hóa',
      description: 'Chuyên khoa tiêu hóa, gan mật',
      category: 'Nội khoa',
      price: 250000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.GASTRO,
    },
    {
      name: 'Khám nội tiết',
      description: 'Điều trị tiểu đường, bệnh lý tuyến giáp',
      category: 'Nội khoa',
      price: 350000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.ENDOCRINE,
    },
    {
      name: 'Khám thần kinh',
      description: 'Chẩn đoán đau đầu, chóng mặt, rối loạn thần kinh, mất ngủ',
      category: 'Thần kinh',
      price: 450000,
      pType: PerformerType.DOCTOR,
      eType: ExamFormType.NEUROLOGY,
    },

    // Lab Services (Nhóm 1 - KTV thực hiện)
    {
      name: 'Tổng phân tích tế bào máu (CBC)',
      description: 'Kiểm tra các thành phần tế bào máu',
      category: 'Xét nghiệm (Lab)',
      price: 150000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.BLOOD_LAB,
    },
    {
      name: 'Đường huyết đói (FBS)',
      description: 'Kiểm tra nồng độ đường trong máu',
      category: 'Xét nghiệm (Lab)',
      price: 80000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.BLOOD_LAB,
    },
    {
      name: 'Chức năng gan (AST, ALT, GGT)',
      description: 'Đánh giá tình trạng viêm gan, tổn thương gan',
      category: 'Xét nghiệm (Lab)',
      price: 240000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.BLOOD_LAB,
    },
    {
      name: 'Chức năng thận (Ure, Creatinin)',
      description: 'Đánh giá khả năng lọc của thận',
      category: 'Xét nghiệm (Lab)',
      price: 160000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.BLOOD_LAB,
    },
    {
      name: 'Tổng phân tích nước tiểu (10 chỉ số)',
      description: 'Kiểm tra các bệnh lý về tiết niệu, thận',
      category: 'Xét nghiệm (Lab)',
      price: 100000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.URINE_LAB,
    },
    {
      name: 'Siêu âm ổ bụng tổng quát',
      description: 'Quan sát các cơ quan nội tạng trong bụng',
      category: 'Chẩn đoán hình ảnh',
      price: 250000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.IMAGING,
    },
    {
      name: 'Siêu âm tim Doppler',
      description: 'Kiểm tra cấu trúc và chức năng tim',
      category: 'Chẩn đoán hình ảnh',
      price: 500000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.IMAGING,
    },
    {
      name: 'X-quang ngực thẳng',
      description: 'Kiểm tra tim, phổi và khung xương sườn',
      category: 'Chẩn đoán hình ảnh',
      price: 150000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.IMAGING,
    },
    {
      name: 'Chụp CT-Scanner đầu',
      description: 'Tầm soát chấn thương hoặc bệnh lý não',
      category: 'Chẩn đoán hình ảnh',
      price: 1200000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.IMAGING,
    },
    {
      name: 'Điện tâm đồ (ECG)',
      description: 'Ghi lại hoạt động điện của tim',
      category: 'Chẩn đoán hình ảnh',
      price: 120000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.ECG,
    },
    {
      name: 'Nội soi dạ dày (không gây mê)',
      description: 'Quan sát trực tiếp thực quản và dạ dày',
      category: 'Chẩn đoán hình ảnh',
      price: 600000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.ENDOSCOPY,
    },
    {
      name: 'Đo chức năng hô hấp',
      description: 'Tầm soát bệnh lý phổi tắc nghẽn',
      category: 'Chẩn đoán hình ảnh',
      price: 200000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.SPIROMETRY,
    },
    {
      name: 'Đo loãng xương (DEXA)',
      description: 'Kiểm tra mật độ xương',
      category: 'Chẩn đoán hình ảnh',
      price: 350000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.BONE_DENSITY,
    },
    {
      name: 'Dịch vụ kỹ thuật khác',
      description: 'Các thủ thuật kỹ thuật chung',
      category: 'Chẩn đoán hình ảnh',
      price: 100000,
      pType: PerformerType.TECHNICIAN,
      lType: LabFormType.GENERAL,
    },
  ];

  const createdServices: (Service & { category: Category | null })[] = [];
  for (const s of servicesData) {
    const created = await prisma.service.create({
      data: {
        name: s.name,
        description: s.description,
        iconUrl: SERVICE_IMAGE_BY_NAME[s.name],
        price: s.price,
        durationMinutes: 30,
        categoryId: categoryMap.get(s.category)!,
        performerType: s.pType,
        examFormType: s.eType || ExamFormType.GENERAL,
        labFormType: s.lType || LabFormType.GENERAL,
        // Tests only, except X-rays (see addReference): a doctor is seen by appointment
        // Nobody can ask for "other" ahead: a doctor names the procedure
        bookableOnline:
          s.pType === PerformerType.TECHNICIAN &&
          s.lType !== LabFormType.GENERAL,
        tags: [],
      },
      include: { category: true },
    });
    createdServices.push(created as Service & { category: Category | null });
  }
  console.log(`  ✅ Created ${servicesData.length} services`);

  // 5. SEED THE OWNER
  console.log('\n👥 Creating users...');
  await prisma.user.create({
    data: {
      id: STATIC_USER_IDS['admin@clinic.com'],
      email: 'admin@clinic.com',
      password: await hashPassword('admin123'),
      ...staffAccount('admin@clinic.com', [StaffRole.OWNER]),
      fullName: 'Quản Trị Viên Hệ Thống',
      avatar: AVATAR_BY_EMAIL['admin@clinic.com'],
      isActive: true,
      isVerified: true,
    },
  });
  console.log('  ✅ Owner created');

  // 6. SEED DOCTORS & TECHNICIANS
  const dbRoomsForProviders = await prisma.room.findMany();
  const consultationRoomsForProviders = dbRoomsForProviders.filter(
    (r) => r.type === RoomType.CONSULTATION,
  );
  const ultrasoundRoomsForProviders = dbRoomsForProviders.filter(
    (r) => r.type === RoomType.ULTRASOUND,
  );
  const labRoomsForProviders = dbRoomsForProviders.filter(
    (r) => r.type === RoomType.LAB,
  );

  const allProviders: ProviderSeed[] = [...DOCTORS, ...TECHNICIANS];
  let seededDocCount = 0;
  for (const p of allProviders) {
    let assignedRoomId: string | null = null;
    if (p.role === StaffRole.DOCTOR) {
      if (consultationRoomsForProviders.length > 0) {
        const room =
          consultationRoomsForProviders[
            seededDocCount % consultationRoomsForProviders.length
          ];
        assignedRoomId = room.id;
        seededDocCount++;
      }
    } else if (p.role === StaffRole.TECHNICIAN) {
      if (
        p.specialties.includes('Xét nghiệm') &&
        labRoomsForProviders.length > 0
      ) {
        assignedRoomId = labRoomsForProviders[0].id;
      } else if (
        p.specialties.includes('Chẩn đoán hình ảnh') &&
        ultrasoundRoomsForProviders.length > 0
      ) {
        assignedRoomId = ultrasoundRoomsForProviders[0].id;
      }
    }

    const user = await prisma.user.create({
      data: {
        id: STATIC_USER_IDS[p.email] || undefined,
        email: p.email,
        password: await hashPassword(
          p.role === StaffRole.DOCTOR ? 'doctor123' : 'technician123',
        ),
        ...staffAccount(
          p.email,
          p.email === CLINICAL_LEAD_EMAIL
            ? [p.role, StaffRole.CLINICAL_LEAD]
            : [p.role],
        ),
        fullName: p.fullName,
        phone: p.phone,
        avatar: AVATAR_BY_EMAIL[p.email],
        gender: p.gender,
        isActive: true,
        isVerified: true,
        doctorProfile: {
          create: {
            specialties: p.specialties,
            qualifications: p.qualifications,
            yearsOfExperience: p.experience,
            bio: p.bio,
            consultationFee: p.consultationFee,
            rating: 4.5 + Math.random() * 0.5,
            reviewCount: Math.floor(Math.random() * 200),
            roomId: assignedRoomId,
          },
        },
      },
    });

    // Link doctor to services matching their specialties
    if (p.role === StaffRole.DOCTOR) {
      const doctorProfile = await prisma.doctorProfile.findUnique({
        where: { userId: user.id },
      });

      if (doctorProfile) {
        for (const service of createdServices) {
          // Check if doctor specialty matches service category or service name
          const isMatch = p.specialties.some(
            (spec) =>
              spec.toLowerCase() === service.category?.name.toLowerCase() ||
              service.name.toLowerCase().includes(spec.toLowerCase()),
          );

          if (isMatch) {
            await prisma.doctorService.create({
              data: {
                doctorProfileId: doctorProfile.id,
                serviceId: service.id,
              },
            });
          }
        }
      }
    }

    // Link technician to categories matching their specializations
    if (p.role === StaffRole.TECHNICIAN) {
      const specCategories = p.specializationCategories || [];
      for (const catName of specCategories) {
        const catId = categoryMap.get(catName);
        if (catId) {
          await prisma.technicianSpecialization.create({
            data: {
              userId: user.id,
              categoryId: catId,
            },
          });
        }
      }
    }

    // Create Working Hours (T2-T7, 08:00 - 17:00)
    for (const day of [
      DayOfWeek.MONDAY,
      DayOfWeek.TUESDAY,
      DayOfWeek.WEDNESDAY,
      DayOfWeek.THURSDAY,
      DayOfWeek.FRIDAY,
      DayOfWeek.SATURDAY,
      DayOfWeek.SUNDAY,
    ]) {
      await prisma.doctorWorkingHours.create({
        data: {
          doctorId: user.id,
          dayOfWeek: day,
          startTime: '08:00',
          endTime: '17:00',
        },
      });
    }
  }
  console.log(
    `  ✅ Created ${allProviders.length} providers with profiles and working hours`,
  );

  // 6b. SEED SCHEDULE SLOTS — 30 days of demo slots for every doctor
  console.log('\n📅 Creating schedule slots...');
  const allDoctors = await prisma.user.findMany({
    where: { roles: { has: StaffRole.DOCTOR }, isActive: true },
    select: {
      id: true,
      doctorProfile: {
        select: {
          roomId: true,
        },
      },
    },
  });
  const consultationRooms = await prisma.room.findMany({
    where: { type: RoomType.CONSULTATION, isActive: true },
    select: { id: true },
  });

  if (allDoctors.length > 0 && consultationRooms.length > 0) {
    const timeBlocks = [
      { start: '08:00', end: '09:00' },
      { start: '09:00', end: '10:00' },
      { start: '10:00', end: '11:00' },
      { start: '13:30', end: '14:30' },
      { start: '14:30', end: '15:30' },
      { start: '15:30', end: '16:30' },
    ];

    // Use VN timezone to get the correct "today" date string, then construct
    // a UTC midnight Date: @db.Date keeps the UTC day, which is then the VN day.
    const todayVN = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
    }).format(new Date()); // e.g. "2026-04-20"
    const today = new Date(todayVN + 'T00:00:00.000Z');

    const slotData: {
      doctorId: string;
      roomId: string;
      date: Date;
      startTime: string;
      endTime: string;
      maxPatients: number;
      bookedCount: number;
      status: ScheduleSlotStatus;
      isActive: boolean;
      maxPreBookings: number;
      maxQueueSize: number;
      preBookedCount: number;
      queueCount: number;
    }[] = [];
    for (let dayOffset = 0; dayOffset < 30; dayOffset++) {
      const slotDate = new Date(today);
      slotDate.setUTCDate(today.getUTCDate() + dayOffset);

      for (let di = 0; di < allDoctors.length; di++) {
        const doc = allDoctors[di];
        const defaultRoom = consultationRooms[di % consultationRooms.length];
        const roomId = doc.doctorProfile?.roomId || defaultRoom.id;
        for (const block of timeBlocks) {
          slotData.push({
            doctorId: doc.id,
            roomId: roomId,
            date: slotDate,
            startTime: block.start,
            endTime: block.end,
            maxPatients: 1,
            bookedCount: 0,
            status: ScheduleSlotStatus.SCHEDULED,
            isActive: true,
            maxPreBookings: 1,
            maxQueueSize: 5,
            preBookedCount: 0,
            queueCount: 0,
          });
        }
      }
    }

    await prisma.doctorScheduleSlot.createMany({ data: slotData });
    console.log(
      `  ✅ Created ${slotData.length} schedule slots across ${allDoctors.length} doctors for 30 days`,
    );
  } else {
    console.warn(
      '  ⚠️ No doctors or consultation rooms found — skipping slot generation',
    );
  }

  // 7. SEED THE OTHER STAFF
  for (const r of OTHER_STAFF) {
    await prisma.user.create({
      data: {
        id: STATIC_USER_IDS[r.email] || undefined,
        email: r.email,
        password: await hashPassword(r.password),
        ...staffAccount(r.email, r.roles),
        fullName: r.fullName,
        phone: r.phone,
        avatar: AVATAR_BY_EMAIL[r.email],
        gender: r.gender,
        isActive: true,
        isVerified: true,
      },
    });
  }
  console.log('  ✅ Other staff created');

  // 8. SEED PATIENTS
  for (const p of PATIENTS) {
    await prisma.user.create({
      data: {
        id: STATIC_USER_IDS[p.email] || undefined,
        email: p.email,
        password: await hashPassword('patient123'),
        accountType: AccountType.PATIENT,
        fullName: p.fullName,
        phone: p.phone,
        loginPhone: p.signsInByPhone ? p.phone : null,
        gender: p.gender,
        isActive: true,
        isVerified: true,
        patientProfile: {
          create: {
            id: STATIC_PATIENT_PROFILE_IDS[p.email] || undefined,
            fullName: p.fullName,
            phone: p.phone,
            email: p.email,
            dateOfBirth: new Date(p.dateOfBirth),
            gender: p.gender,
            bloodType: p.bloodType,
            dataNoticeAt: new Date(),
            allowsReminders: true,
            consents: {
              create: [
                { purpose: 'DATA_NOTICE', given: true },
                { purpose: 'REMINDERS', given: true },
              ],
            },
            patientCode: generatePatientCode(),
          },
        },
      },
    });
  }
  // A child whose record the front desk has opened, and a mother it has not
  const linh = await prisma.user.findUniqueOrThrow({
    where: { email: 'patient.linh@gmail.com' },
  });
  for (const relative of RELATIVES) {
    const { relation, status, dateOfBirth, ...person } = relative;
    await prisma.familyLink.create({
      data: {
        relation,
        status,
        user: { connect: { id: linh.id } },
        patientProfile: {
          create: {
            ...person,
            dateOfBirth: new Date(dateOfBirth),
            isGuest: true,
            patientCode: generatePatientCode(),
          },
        },
      },
    });
  }
  // The app continues from here, so its next patient code is free
  await prisma.sequenceCounter.create({
    data: { key: PATIENT_CODE_PREFIX, value: lastPatientNumber },
  });
  console.log('  ✅ Patients created');

  // 12. SEED ICD10 CODES
  console.log('\n🩺 Seeding ICD-10 codes...');
  const icd10Path = path.join(__dirname, '../../Tools/icd10_vietnamese.json');
  if (fs.existsSync(icd10Path)) {
    try {
      const icd10Data = JSON.parse(
        fs.readFileSync(icd10Path, 'utf8'),
      ) as Icd10Item[];
      console.log(`  Found ${icd10Data.length} ICD-10 codes. Importing...`);

      const chunkSize = 1000;
      for (let i = 0; i < icd10Data.length; i += chunkSize) {
        const chunk = icd10Data
          .slice(i, i + chunkSize)
          .map((item: Icd10Item) => ({
            code: item.code,
            name: item.name,
          }));
        await prisma.icd10Code.createMany({
          data: chunk,
          skipDuplicates: true,
        });
        if (i % 5000 === 0) {
          console.log(
            `    Imported ${i + chunk.length}/${icd10Data.length}...`,
          );
        }
      }
      console.log('  ✅ ICD-10 codes seeded successfully');
    } catch (error) {
      console.error('  ❌ Error seeding ICD-10 codes:', error);
    }
  } else {
    console.warn('  ⚠️ ICD-10 file not found at', icd10Path);
  }

  // Names and texts in English, and the most common diagnoses
  await addTranslations(prisma);

  // 13. SEED MEDICINES
  console.log('\n💊 Seeding medicines...');
  const crawlMedicinesPath = path.join(
    __dirname,
    '../../Tools/crawl/medicines.json',
  );
  let medicinesToSeed: Prisma.MedicineCreateManyInput[] = MEDICINES.map(
    (med) => ({
      code: med.code,
      genericName: med.genericName,
      brandName: med.brandName || null,
      concentration: med.concentration || null,
      dosageForm: med.dosageForm || null,
      defaultUnit: med.defaultUnit || 'viên',
      defaultPrice: med.defaultPrice,
      notes: null,
      registrationNumber: null,
      ingredients: null,
      sideEffects: null,
      warnings: null,
      manufacturerBrand: null,
      country: null,
      imagePath: null,
      imageUrl: null,
      sourceUrl: null,
      sourceSite: null,
      usage: null,
      uses: null,
      stockQuantity: med.stockQuantity || 100,
      isActive: true,
    }),
  );

  if (fs.existsSync(crawlMedicinesPath)) {
    try {
      console.log(`  🔍 Found crawled medicines file at ${crawlMedicinesPath}`);
      const rawData = fs.readFileSync(crawlMedicinesPath, 'utf8');
      const crawledMedicines = JSON.parse(rawData) as CrawledMedicine[];
      if (Array.isArray(crawledMedicines) && crawledMedicines.length > 0) {
        console.log(
          `  📦 Loaded ${crawledMedicines.length} medicines from crawl tool.`,
        );
        medicinesToSeed = crawledMedicines.map((med) => ({
          code: med.code,
          genericName: med.genericName || 'Chưa rõ',
          brandName: med.brandName || null,
          concentration: med.concentration || null,
          dosageForm: med.dosageForm || null,
          defaultUnit: med.defaultUnit || 'viên',
          defaultPrice: med.defaultPrice ? Number(med.defaultPrice) : 0.0,
          notes: med.notes || null,
          registrationNumber: med.registrationNumber || null,
          kind: /ĐKSP|XNCB|ĐKCB/iu.test(med.registrationNumber ?? '')
            ? MedicineKind.SUPPLEMENT
            : MedicineKind.DRUG,
          ingredients: med.ingredients || null,
          sideEffects: med.sideEffects || null,
          warnings: med.warnings || null,
          manufacturerBrand: med.manufacturerBrand || null,
          country: med.country || null,
          imagePath: med.imagePath || null,
          imageUrl: med.imageUrl || null,
          sourceUrl: med.sourceUrl || null,
          sourceSite: med.sourceSite || null,
          usage: med.usage || null,
          uses: med.uses || null,
          stockQuantity: 100,
          isActive: true,
        }));
      }
    } catch (err) {
      console.error('  ❌ Error loading/parsing medicines.json:', err);
    }
  } else {
    console.warn(
      `  ⚠️ Crawled medicines file not found at ${crawlMedicinesPath}. Falling back to default list.`,
    );
  }

  const batchSize = 100;
  let seededCount = 0;
  for (let i = 0; i < medicinesToSeed.length; i += batchSize) {
    const batch = medicinesToSeed.slice(i, i + batchSize);
    await prisma.medicine.createMany({
      data: batch,
      skipDuplicates: true,
    });
    seededCount += batch.length;
  }
  console.log(
    `  ✅ Seeded ${seededCount} medicines successfully (including potential duplicates skipped)`,
  );

  await addBatches(prisma);
  await addReference(prisma);
  console.log('  ✅ Added batches, test ranges, procedures and interactions');

  console.log('\n🚀 Database seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
