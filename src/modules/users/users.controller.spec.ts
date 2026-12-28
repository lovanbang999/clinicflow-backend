import { ApiException } from 'src/common/exceptions/api.exception';
import { staffUser } from 'src/common/testing/auth-user';
import { TokenService } from 'src/modules/auth/services/token.service';
import { Test, TestingModule } from '@nestjs/testing';
import { Gender } from '@prisma/client';
import { PatientsService } from 'src/modules/users/services/patients.service';
import { TechniciansService } from 'src/modules/users/services/technicians.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { FilterPatientDto } from './dto/filter-patient.dto';
import {
  CreateGuestPatientDto,
  RegisterPatientDto,
} from './dto/quick-create-patient.dto';
import { UpdatePatientProfileDto } from './dto/update-patient-profile.dto';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('UsersController', () => {
  let controller: UsersController;
  let serviceMock: Record<string, jest.Mock>;
  const receptionist = staffUser('RECEPTIONIST');

  beforeEach(async () => {
    serviceMock = {
      findPublicDoctors: jest.fn(),
      findPublicDoctor: jest.fn(),
      registerPatient: jest.fn(),
      createGuestPatient: jest.fn(),
      findAllPatients: jest.fn(),
      getPatientsStats: jest.fn(),
      updatePatientProfile: jest.fn(),
      getTechnicians: jest.fn(),
      addTechnicianSpecialization: jest.fn(),
      removeTechnicianSpecialization: jest.fn(),
      findOne: jest.fn(),
      changePassword: jest.fn(),
      updateProfile: jest.fn(),
      generateTokenPair: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: serviceMock,
        },
        {
          provide: TechniciansService,
          useValue: serviceMock,
        },
        {
          provide: TokenService,
          useValue: serviceMock,
        },
        {
          provide: PatientsService,
          useValue: serviceMock,
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('getPublicDoctors should delegate to findPublicDoctors with queries', async () => {
    serviceMock.findPublicDoctors.mockResolvedValue([]);
    const result = await controller.getPublicDoctors('s-1', 2, 10);
    expect(result).toEqual([]);
    expect(serviceMock.findPublicDoctors).toHaveBeenCalledWith({
      serviceId: 's-1',
      page: 2,
      limit: 10,
    });
  });

  it('getPublicDoctor should delegate to findPublicDoctor', async () => {
    serviceMock.findPublicDoctor.mockResolvedValue({ id: 'doc-1' });
    const result = await controller.getPublicDoctor('doc-1');
    expect(result).toEqual({ id: 'doc-1' });
    expect(serviceMock.findPublicDoctor).toHaveBeenCalledWith('doc-1');
  });

  it('registerPatient should delegate to registerPatient with dto', async () => {
    const dto: RegisterPatientDto = {
      email: 'pat@clinic.com',
      fullName: 'Alice',
      phone: '0901234567',
      gender: Gender.FEMALE,
      dateOfBirth: '2000-01-01',
      address: 'Hanoi',
    };
    serviceMock.registerPatient.mockResolvedValue({ id: 'p-1' });
    const result = await controller.registerPatient(receptionist, dto);
    expect(result).toEqual({ id: 'p-1' });
    expect(serviceMock.registerPatient).toHaveBeenCalledWith(dto);
  });

  it('createGuestPatient should delegate to createGuestPatient with dto', async () => {
    const dto: CreateGuestPatientDto = {
      fullName: 'Bob',
      phone: '0901234568',
      gender: Gender.MALE,
      dateOfBirth: '1990-01-01',
      address: 'Da Nang',
    };
    serviceMock.createGuestPatient.mockResolvedValue({ id: 'p-2' });
    const result = await controller.createGuestPatient(receptionist, dto);
    expect(result).toEqual({ id: 'p-2' });
    expect(serviceMock.createGuestPatient).toHaveBeenCalledWith(dto);
  });

  it('findAllPatients should delegate to findAllPatients with query dto', async () => {
    const dto: FilterPatientDto = { search: 'Bob', page: 1, limit: 10 };
    serviceMock.findAllPatients.mockResolvedValue([]);
    const result = await controller.findAllPatients(dto);
    expect(result).toEqual([]);
    expect(serviceMock.findAllPatients).toHaveBeenCalledWith(dto);
  });

  it('getPatientsStats should delegate to getPatientsStats', async () => {
    serviceMock.getPatientsStats.mockResolvedValue({ total: 100 });
    const result = await controller.getPatientsStats();
    expect(result).toEqual({ total: 100 });
    expect(serviceMock.getPatientsStats).toHaveBeenCalled();
  });

  it('updatePatientProfile should delegate to updatePatientProfile with id and dto', async () => {
    const dto: UpdatePatientProfileDto = { fullName: 'Bob Updated' };
    serviceMock.updatePatientProfile.mockResolvedValue({ id: 'p-2' });
    const result = await controller.updatePatientProfile(
      receptionist,
      'p-2',
      dto,
    );
    expect(result).toEqual({ id: 'p-2' });
    expect(serviceMock.updatePatientProfile).toHaveBeenCalledWith('p-2', dto);
  });

  it('getTechnicians should delegate to getTechnicians', async () => {
    serviceMock.getTechnicians.mockResolvedValue([]);
    const result = await controller.getTechnicians('cat-1');
    expect(result).toEqual([]);
    expect(serviceMock.getTechnicians).toHaveBeenCalledWith('cat-1');
  });

  it('addTechnicianSpecialization should delegate to addTechnicianSpecialization', async () => {
    serviceMock.addTechnicianSpecialization.mockResolvedValue({
      success: true,
    });
    const result = await controller.addTechnicianSpecialization('t-1', 'cat-1');
    expect(result).toEqual({ success: true });
    expect(serviceMock.addTechnicianSpecialization).toHaveBeenCalledWith(
      't-1',
      'cat-1',
    );
  });

  it('removeTechnicianSpecialization should delegate to removeTechnicianSpecialization', async () => {
    serviceMock.removeTechnicianSpecialization.mockResolvedValue({
      success: true,
    });
    const result = await controller.removeTechnicianSpecialization(
      't-1',
      'cat-1',
    );
    expect(result).toEqual({ success: true });
    expect(serviceMock.removeTechnicianSpecialization).toHaveBeenCalledWith(
      't-1',
      'cat-1',
    );
  });

  it('getCurrentUser should delegate to findOne with current user id', async () => {
    serviceMock.findOne.mockResolvedValue({ id: 'u-1' });
    const result = await controller.getCurrentUser('u-1');
    expect(result).toEqual({ id: 'u-1' });
    expect(serviceMock.findOne).toHaveBeenCalledWith('u-1');
  });

  it('keeps the health details on file when the front desk saves the form', async () => {
    await controller.updatePatientProfile(receptionist, 'p-2', {
      fullName: 'Bob',
      allergies: '',
    });
    expect(serviceMock.updatePatientProfile).toHaveBeenCalledWith('p-2', {
      fullName: 'Bob',
    });
    expect(() =>
      controller.updatePatientProfile(receptionist, 'p-2', {
        allergies: 'Penicillin',
      }),
    ).toThrow(ApiException);
  });

  it('updateCurrentUser should delegate to updateProfile', async () => {
    serviceMock.updateProfile.mockResolvedValue({ id: 'u-1' });
    const dto = { fullName: 'Alice' };
    await expect(controller.updateCurrentUser('u-1', dto)).resolves.toEqual({
      id: 'u-1',
    });
    expect(serviceMock.updateProfile).toHaveBeenCalledWith('u-1', dto);
  });

  it('changePassword starts a new session, its refresh token only in the cookie', async () => {
    const dto: ChangePasswordDto = {
      currentPassword: 'old',
      newPassword: 'newPassword123',
    };
    serviceMock.generateTokenPair.mockResolvedValue({
      accessToken: 'access',
      refreshToken: 'refresh',
    });
    const res = { cookie: jest.fn() };
    const result = await controller.changePassword(
      receptionist,
      dto,
      res as never,
    );
    expect(serviceMock.changePassword).toHaveBeenCalledWith(
      receptionist.id,
      dto,
    );
    expect(result).toEqual({ accessToken: 'access' });
    expect(res.cookie).toHaveBeenCalledWith(
      'sclinic_refresh',
      'refresh',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
    );
  });
});
