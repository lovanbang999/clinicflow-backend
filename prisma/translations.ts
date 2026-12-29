import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { createPgAdapter } from '../src/core/database/prisma/pg-adapter';

/**
 * English texts of the demo catalogue, found by their Vietnamese name.
 * The seed calls addTranslations(); `yarn db:translations` adds them to a
 * database that already holds the demo data. Running it again changes nothing
 * that somebody edited since.
 */
const LOCALE = 'en';

type Named = Record<string, [name: string, description: string]>;

const SERVICES: Named = {
  'Khám nội tổng quát': [
    'General internal medicine',
    'Regular check-ups and screening for internal diseases',
  ],
  'Khám tim mạch': ['Cardiology', 'Heart, blood vessels and blood pressure'],
  'Khám nhi khoa': [
    'Paediatrics',
    'Examinations and health advice for children',
  ],
  'Khám xương khớp': [
    'Bones and joints',
    'Diagnosis of muscle, bone and joint problems',
  ],
  'Khám sản phụ khoa': [
    'Obstetrics and gynaecology',
    'Pregnancy check-ups, gynaecology and reproductive health advice',
  ],
  'Khám tâm lý': ['Psychology', 'Psychological counselling and therapy'],
  'Khám mắt': ['Eye examination', 'Vision tests and eye diseases'],
  'Khám tai mũi họng': [
    'Ear, nose and throat',
    'Endoscopy and examination of ear, nose and throat diseases',
  ],
  'Khám da liễu': ['Dermatology', 'Skin diseases and cosmetic dermatology'],
  'Khám răng hàm mặt': [
    'Dentistry',
    'Examination and treatment of teeth and mouth',
  ],
  'Khám tiêu hóa': [
    'Gastroenterology',
    'Digestive system, liver and gallbladder',
  ],
  'Khám nội tiết': ['Endocrinology', 'Diabetes and thyroid diseases'],
  'Khám thần kinh': [
    'Neurology',
    'Headache, dizziness, nerve disorders and insomnia',
  ],
  'Tổng phân tích tế bào máu (CBC)': [
    'Complete blood count (CBC)',
    'Counts the different cells in the blood',
  ],
  'Đường huyết đói (FBS)': [
    'Fasting blood sugar (FBS)',
    'Measures the sugar level in the blood',
  ],
  'Chức năng gan (AST, ALT, GGT)': [
    'Liver function (AST, ALT, GGT)',
    'Shows liver inflammation or damage',
  ],
  'Chức năng thận (Ure, Creatinin)': [
    'Kidney function (urea, creatinine)',
    'Shows how well the kidneys filter the blood',
  ],
  'Tổng phân tích nước tiểu (10 chỉ số)': [
    'Urinalysis (10 parameters)',
    'Checks for urinary tract and kidney diseases',
  ],
  'Siêu âm ổ bụng tổng quát': [
    'Abdominal ultrasound',
    'Looks at the organs inside the abdomen',
  ],
  'Siêu âm tim Doppler': [
    'Doppler echocardiogram',
    'Checks the structure and function of the heart',
  ],
  'X-quang ngực thẳng': ['Chest X-ray', 'Checks the heart, lungs and ribs'],
  'Chụp CT-Scanner đầu': [
    'Head CT scan',
    'Looks for injuries or diseases of the brain',
  ],
  'Điện tâm đồ (ECG)': [
    'Electrocardiogram (ECG)',
    'Records the electrical activity of the heart',
  ],
  'Nội soi dạ dày (không gây mê)': [
    'Gastroscopy (without anaesthesia)',
    'A direct look at the oesophagus and stomach',
  ],
  'Đo chức năng hô hấp': ['Spirometry', 'Screens for obstructive lung disease'],
  'Đo loãng xương (DEXA)': [
    'Bone density scan (DEXA)',
    'Measures how dense the bones are',
  ],
  'Dịch vụ kỹ thuật khác': [
    'Other technical service',
    'General technical procedures',
  ],
};

const CATEGORIES: Record<string, string> = {
  'Nội khoa': 'Internal medicine',
  'Xét nghiệm (Lab)': 'Laboratory',
  'Chẩn đoán hình ảnh': 'Medical imaging',
  'Nhi khoa': 'Paediatrics',
  'Sản phụ khoa': 'Obstetrics and gynaecology',
  'Chấn thương chỉnh hình': 'Orthopaedics',
  'Tâm lý': 'Psychology',
  'Tai Mũi Họng': 'Ear, nose and throat',
  'Da liễu': 'Dermatology',
  'Nha khoa': 'Dentistry',
  'Nhãn khoa': 'Ophthalmology',
  'Thần kinh': 'Neurology',
};

/** Longest first, so "Phòng khám" never matches inside another name. */
const ROOMS: [RegExp, string][] = [
  [/^Phòng khám (\d+)$/, 'Consultation room $1'],
  [/^Phòng siêu âm (\d+)$/, 'Ultrasound room $1'],
  [/^Phòng xét nghiệm$/, 'Laboratory'],
  [/^Phòng thủ thuật$/, 'Procedure room'],
  [/^Phòng chờ tầng (\d+)$/, 'Waiting room, floor $1'],
];

const BIOS: Record<string, string> = {
  'Bác sĩ có 15 năm kinh nghiệm trong lĩnh vực nội tổng quát, tận tâm với bệnh nhân.':
    'A dedicated doctor with 15 years of experience in general internal medicine.',
  'Chuyên gia tim mạch với 12 năm kinh nghiệm, từng tu nghiệp tại Nhật Bản.':
    'A cardiologist with 12 years of experience who trained in Japan.',
  'Chuyên gia đầu ngành về chấn thương chỉnh hình với hơn 20 năm kinh nghiệm phẫu thuật.':
    'A leading orthopaedic specialist with more than 20 years of surgical experience.',
  'Bác sĩ Nhi khoa tận tâm, yêu trẻ, có kinh nghiệm xử lý các bệnh lý nhi khoa phổ biến.':
    'A caring paediatrician, experienced with common childhood diseases.',
  'Chuyên gia tư vấn tâm lý, hỗ trợ điều trị trầm cảm, lo âu và các rối loạn tâm thần.':
    'A counselling specialist who supports people with depression, anxiety and other mental disorders.',
  'Chuyên khám thai định kỳ, tư vấn sức khỏe sinh sản và điều trị phụ khoa.':
    'Regular pregnancy check-ups, reproductive health advice and gynaecological treatment.',
  'Chuyên gia nội soi tiêu hóa, điều trị các bệnh lý dạ dày, đại tràng và gan mật.':
    'A digestive endoscopy specialist who treats stomach, colon, liver and gallbladder diseases.',
  'Chuyên điều trị tiểu đường, cường giáp và các rối loạn nội tiết phức tạp.':
    'Treats diabetes, hyperthyroidism and complex hormonal disorders.',
  'Bác sĩ chuyên khoa Tai Mũi Họng, giàu kinh nghiệm điều trị viêm xoang, viêm họng mãn tính.':
    'An ear, nose and throat specialist, experienced with sinusitis and chronic sore throat.',
  'Chuyên điều trị các bệnh dị ứng, hen suyễn và các vấn đề miễn dịch hệ thống.':
    'Treats allergies, asthma and disorders of the immune system.',
  'Chuyên gia thần kinh, điều trị đau đầu, mất ngủ, tiền đình và các bệnh lý não bộ.':
    'A neurologist who treats headache, insomnia, balance disorders and brain diseases.',
  'Tư vấn chế độ dinh dưỡng cho người bệnh, trẻ em và người muốn giảm cân khoa học.':
    'Nutrition advice for patients, children and people who want to lose weight safely.',
  'Hỗ trợ bệnh nhân hồi phục sau phẫu thuật hoặc sau tai biến mạch máu não.':
    'Helps patients recover after surgery or a stroke.',
  'Chuyên điều trị các bệnh lý phổi, viêm phế quản và tắc nghẽn phổi mãn tính COPD.':
    'Treats lung diseases, bronchitis and chronic obstructive pulmonary disease (COPD).',
  'Chuyên da liễu và thẩm mỹ nội khoa, điều trị mụn, nám và trẻ hóa làn da.':
    'Dermatology and cosmetic care: acne, melasma and skin rejuvenation.',
  'Chuyên gia nhãn khoa, chuyên khám và điều trị các bệnh lý về mắt và tật khúc xạ.':
    'An ophthalmologist who treats eye diseases and refractive errors.',
  'Bác sĩ nha khoa giỏi, chuyên về phục hình răng và nha khoa thẩm mỹ.':
    'A dentist specialised in dental restoration and cosmetic dentistry.',
  'Kỹ thuật viên xét nghiệm tận tâm, chính xác.':
    'A careful and precise laboratory technician.',
  'Kỹ thuật viên chuyên về Siêu âm và X-quang.':
    'A technician for ultrasound and X-ray.',
};

/** The diagnoses a general clinic writes most often. The full list comes from Tools/. */
export const COMMON_ICD10: [code: string, vi: string, en: string][] = [
  [
    'A09',
    'Viêm dạ dày ruột và đại tràng nhiễm trùng',
    'Infectious gastroenteritis and colitis',
  ],
  ['B34.9', 'Nhiễm virus, không đặc hiệu', 'Viral infection, unspecified'],
  ['B35.4', 'Nấm da thân', 'Tinea corporis'],
  [
    'D50.9',
    'Thiếu máu do thiếu sắt, không đặc hiệu',
    'Iron deficiency anaemia, unspecified',
  ],
  ['E03.9', 'Suy giáp, không đặc hiệu', 'Hypothyroidism, unspecified'],
  ['E05.9', 'Nhiễm độc giáp, không đặc hiệu', 'Thyrotoxicosis, unspecified'],
  [
    'E11.9',
    'Đái tháo đường típ 2 không có biến chứng',
    'Type 2 diabetes mellitus without complications',
  ],
  ['E66.9', 'Béo phì, không đặc hiệu', 'Obesity, unspecified'],
  ['E78.5', 'Tăng lipid máu, không đặc hiệu', 'Hyperlipidaemia, unspecified'],
  [
    'F32.9',
    'Giai đoạn trầm cảm, không đặc hiệu',
    'Depressive episode, unspecified',
  ],
  ['F41.1', 'Rối loạn lo âu lan tỏa', 'Generalized anxiety disorder'],
  ['G43.9', 'Đau nửa đầu Migraine, không đặc hiệu', 'Migraine, unspecified'],
  ['G44.2', 'Đau đầu do căng thẳng', 'Tension-type headache'],
  [
    'G47.0',
    'Rối loạn vào giấc và duy trì giấc ngủ (mất ngủ)',
    'Disorders of initiating and maintaining sleep (insomnias)',
  ],
  ['H10.9', 'Viêm kết mạc, không đặc hiệu', 'Conjunctivitis, unspecified'],
  ['H52.1', 'Cận thị', 'Myopia'],
  ['H66.9', 'Viêm tai giữa, không đặc hiệu', 'Otitis media, unspecified'],
  ['H81.1', 'Chóng mặt kịch phát lành tính', 'Benign paroxysmal vertigo'],
  [
    'I10',
    'Tăng huyết áp vô căn (nguyên phát)',
    'Essential (primary) hypertension',
  ],
  [
    'I20.9',
    'Cơn đau thắt ngực, không đặc hiệu',
    'Angina pectoris, unspecified',
  ],
  [
    'I25.9',
    'Bệnh tim thiếu máu cục bộ mạn, không đặc hiệu',
    'Chronic ischaemic heart disease, unspecified',
  ],
  [
    'J00',
    'Viêm mũi họng cấp (cảm thường)',
    'Acute nasopharyngitis (common cold)',
  ],
  ['J01.9', 'Viêm xoang cấp, không đặc hiệu', 'Acute sinusitis, unspecified'],
  ['J02.9', 'Viêm họng cấp, không đặc hiệu', 'Acute pharyngitis, unspecified'],
  [
    'J03.9',
    'Viêm amidan cấp, không đặc hiệu',
    'Acute tonsillitis, unspecified',
  ],
  [
    'J06.9',
    'Nhiễm trùng đường hô hấp trên cấp, không đặc hiệu',
    'Acute upper respiratory infection, unspecified',
  ],
  [
    'J11.1',
    'Cúm với biểu hiện hô hấp khác, virus không định danh',
    'Influenza with other respiratory manifestations, virus not identified',
  ],
  ['J18.9', 'Viêm phổi, không đặc hiệu', 'Pneumonia, unspecified'],
  [
    'J20.9',
    'Viêm phế quản cấp, không đặc hiệu',
    'Acute bronchitis, unspecified',
  ],
  [
    'J30.4',
    'Viêm mũi dị ứng, không đặc hiệu',
    'Allergic rhinitis, unspecified',
  ],
  [
    'J44.9',
    'Bệnh phổi tắc nghẽn mạn tính, không đặc hiệu',
    'Chronic obstructive pulmonary disease, unspecified',
  ],
  ['J45.9', 'Hen, không đặc hiệu', 'Asthma, unspecified'],
  ['K02.9', 'Sâu răng, không đặc hiệu', 'Dental caries, unspecified'],
  [
    'K21.0',
    'Bệnh trào ngược dạ dày - thực quản với viêm thực quản',
    'Gastro-oesophageal reflux disease with oesophagitis',
  ],
  [
    'K21.9',
    'Bệnh trào ngược dạ dày - thực quản không có viêm thực quản',
    'Gastro-oesophageal reflux disease without oesophagitis',
  ],
  ['K29.7', 'Viêm dạ dày, không đặc hiệu', 'Gastritis, unspecified'],
  [
    'K58.9',
    'Hội chứng ruột kích thích không tiêu chảy',
    'Irritable bowel syndrome without diarrhoea',
  ],
  ['K59.0', 'Táo bón', 'Constipation'],
  [
    'K76.0',
    'Gan nhiễm mỡ, chưa phân loại nơi khác',
    'Fatty (change of) liver, not elsewhere classified',
  ],
  ['L20.9', 'Viêm da cơ địa, không đặc hiệu', 'Atopic dermatitis, unspecified'],
  ['L30.9', 'Viêm da, không đặc hiệu', 'Dermatitis, unspecified'],
  ['L50.9', 'Mày đay, không đặc hiệu', 'Urticaria, unspecified'],
  ['L70.0', 'Trứng cá thường', 'Acne vulgaris'],
  ['M10.9', 'Gút, không đặc hiệu', 'Gout, unspecified'],
  ['M17.9', 'Thoái hóa khớp gối, không đặc hiệu', 'Gonarthrosis, unspecified'],
  ['M54.2', 'Đau vùng cổ gáy', 'Cervicalgia'],
  ['M54.5', 'Đau thắt lưng', 'Low back pain'],
  ['M81.9', 'Loãng xương, không đặc hiệu', 'Osteoporosis, unspecified'],
  [
    'N18.9',
    'Bệnh thận mạn, không đặc hiệu',
    'Chronic kidney disease, unspecified',
  ],
  ['N30.0', 'Viêm bàng quang cấp', 'Acute cystitis'],
  [
    'N39.0',
    'Nhiễm trùng đường tiết niệu, vị trí không xác định',
    'Urinary tract infection, site not specified',
  ],
  ['N76.0', 'Viêm âm đạo cấp', 'Acute vaginitis'],
  ['R05', 'Ho', 'Cough'],
  ['R07.4', 'Đau ngực, không đặc hiệu', 'Chest pain, unspecified'],
  [
    'R10.4',
    'Đau bụng khác và không đặc hiệu',
    'Other and unspecified abdominal pain',
  ],
  ['R42', 'Choáng váng và chóng mặt', 'Dizziness and giddiness'],
  ['R50.9', 'Sốt, không đặc hiệu', 'Fever, unspecified'],
  ['R51', 'Đau đầu', 'Headache'],
  ['Z00.0', 'Khám sức khỏe tổng quát', 'General medical examination'],
  [
    'Z34.9',
    'Theo dõi thai bình thường, không đặc hiệu',
    'Supervision of normal pregnancy, unspecified',
  ],
];

export async function addTranslations(prisma: PrismaClient) {
  const skip = { skipDuplicates: true };
  const [services, categories, rooms, doctors] = await Promise.all([
    prisma.service.findMany({ select: { id: true, name: true } }),
    prisma.category.findMany({ select: { id: true, name: true } }),
    prisma.room.findMany({ select: { id: true, name: true } }),
    prisma.doctorProfile.findMany({ select: { id: true, bio: true } }),
  ]);

  await prisma.serviceTranslation.createMany({
    data: services.flatMap(({ id, name }) => {
      const texts = SERVICES[name];
      return texts
        ? {
            serviceId: id,
            locale: LOCALE,
            name: texts[0],
            description: texts[1],
          }
        : [];
    }),
    ...skip,
  });
  await prisma.categoryTranslation.createMany({
    data: categories.flatMap(({ id, name }) =>
      CATEGORIES[name]
        ? { categoryId: id, locale: LOCALE, name: CATEGORIES[name] }
        : [],
    ),
    ...skip,
  });
  await prisma.roomTranslation.createMany({
    data: rooms.flatMap(({ id, name }) => {
      const rule = ROOMS.find(([pattern]) => pattern.test(name));
      return rule
        ? { roomId: id, locale: LOCALE, name: name.replace(rule[0], rule[1]) }
        : [];
    }),
    ...skip,
  });
  await prisma.doctorProfileTranslation.createMany({
    data: doctors.flatMap(({ id, bio }) =>
      bio && BIOS[bio]
        ? { doctorProfileId: id, locale: LOCALE, bio: BIOS[bio] }
        : [],
    ),
    ...skip,
  });

  await prisma.icd10Code.createMany({
    data: COMMON_ICD10.map(([code, name, nameEn]) => ({ code, name, nameEn })),
    ...skip,
  });
  for (const [code, , nameEn] of COMMON_ICD10) {
    await prisma.icd10Code.updateMany({
      where: { code, nameEn: null },
      data: { nameEn },
    });
  }
}

if (require.main === module) {
  const prisma = new PrismaClient({ adapter: createPgAdapter() });
  addTranslations(prisma)
    .then(() => console.log('Translations added'))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
