import { staffUser } from 'src/common/testing/auth-user';
import { Test, TestingModule } from '@nestjs/testing';
import { MedicalRecordsController } from './medical-records.controller';
import { MedicalRecordsService } from './medical-records.service';

describe('MedicalRecordsController', () => {
  let controller: MedicalRecordsController;
  let serviceMock: Record<string, jest.Mock>;

  const mockUser = staffUser('DOCTOR', {
    id: 'u-1',
    email: 'test@example.com',
  });

  beforeEach(async () => {
    serviceMock = {
      savePrescription: jest.fn(),
      searchICD10: jest.fn(),
      searchMedicines: jest.fn(),
      getPatientHistory: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MedicalRecordsController],
      providers: [
        {
          provide: MedicalRecordsService,
          useValue: serviceMock,
        },
      ],
    }).compile();

    controller = module.get<MedicalRecordsController>(MedicalRecordsController);
  });

  it('searchICD10 should delegate to medicalRecordsService.searchICD10', async () => {
    serviceMock.searchICD10.mockResolvedValue([]);
    const result = await controller.searchICD10('cholera');
    expect(result).toEqual([]);
    expect(serviceMock.searchICD10).toHaveBeenCalledWith('cholera');
  });

  it('searchMedicines should delegate to medicalRecordsService.searchMedicines', async () => {
    serviceMock.searchMedicines.mockResolvedValue([]);
    const result = await controller.searchMedicines('para');
    expect(result).toEqual([]);
    expect(serviceMock.searchMedicines).toHaveBeenCalledWith('para');
  });

  it('getPatientHistory should delegate to medicalRecordsService.getPatientHistory', async () => {
    serviceMock.getPatientHistory.mockResolvedValue([]);
    const result = await controller.getPatientHistory('p-1', mockUser, 2, 5);
    expect(result).toEqual([]);
    expect(serviceMock.getPatientHistory).toHaveBeenCalledWith(
      'p-1',
      2,
      5,
      mockUser,
    );
  });
});
