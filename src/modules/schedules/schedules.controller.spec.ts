import { ApiException } from 'src/common/exceptions/api.exception';
import { patientUser, staffUser } from 'src/common/testing/auth-user';
import { Test, TestingModule } from '@nestjs/testing';
import { DayOfWeek } from '@prisma/client';
import { SlotsService } from 'src/modules/schedules/services/slots.service';
import { AvailableSlotsQueryDto } from './dto/available-slots-query.dto';
import { BulkUpdateWorkingHoursDto } from './dto/bulk-update-working-hours.dto';
import { SchedulesController } from './schedules.controller';
import { SchedulesService } from './schedules.service';

describe('SchedulesController', () => {
  let controller: SchedulesController;
  let serviceMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    serviceMock = {
      getAvailableSlots: jest.fn(),
      reserveSlot: jest.fn(),
      releaseSlot: jest.fn(),
      bulkUpdateWorkingHours: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SchedulesController],
      providers: [
        { provide: SchedulesService, useValue: serviceMock },
        { provide: SlotsService, useValue: serviceMock },
      ],
    }).compile();

    controller = module.get<SchedulesController>(SchedulesController);
  });

  describe('getAvailableSlots', () => {
    it('should call getAvailableSlots with queryDto', async () => {
      const query: AvailableSlotsQueryDto = {
        doctorId: 'doc-123',
        date: '2026-07-20',
        serviceId: 'srv-123',
        patientId: 'patient-123',
      };
      const expected = { availableSlots: ['09:00'] };
      serviceMock.getAvailableSlots.mockResolvedValue(expected);

      const result = await controller.getAvailableSlots(query);

      expect(serviceMock.getAvailableSlots).toHaveBeenCalledWith(query);
      expect(result).toBe(expected);
    });
  });

  describe('reserveSlot', () => {
    it('should call reserveSlot with params and user', async () => {
      const mockUser = patientUser({ id: 'patient-user-id' });
      const body = {
        doctorId: 'doc-123',
        date: '2026-07-20',
        startTime: '09:00',
        patientProfileId: 'profile-123',
      };
      const expected = { success: true };
      serviceMock.reserveSlot.mockResolvedValue(expected);

      const result = await controller.reserveSlot(mockUser, body);

      expect(serviceMock.reserveSlot).toHaveBeenCalledWith(
        'doc-123',
        '2026-07-20',
        '09:00',
        'profile-123',
        mockUser,
      );
      expect(result).toBe(expected);
    });
  });

  describe('releaseSlot', () => {
    it('should call releaseSlot with params and user', async () => {
      const mockUser = patientUser({ id: 'patient-user-id' });
      const body = {
        doctorId: 'doc-123',
        date: '2026-07-20',
        startTime: '09:00',
        patientProfileId: 'profile-123',
      };
      const expected = { success: true };
      serviceMock.releaseSlot.mockResolvedValue(expected);

      const result = await controller.releaseSlot(mockUser, body);

      expect(serviceMock.releaseSlot).toHaveBeenCalledWith(
        'doc-123',
        '2026-07-20',
        '09:00',
        'profile-123',
        mockUser,
      );
      expect(result).toBe(expected);
    });
  });

  describe('bulkUpdateWorkingHours', () => {
    it('should call bulkUpdateWorkingHours with DTO and current user', async () => {
      const mockUser = staffUser('DOCTOR', { id: 'doc-123' });
      const dto: BulkUpdateWorkingHoursDto = {
        doctorId: 'doc-123',
        items: [
          {
            dayOfWeek: DayOfWeek.MONDAY,
            startTime: '09:00',
            endTime: '12:00',
            enabled: true,
          },
        ],
      };
      const expected = { success: true };
      serviceMock.bulkUpdateWorkingHours.mockResolvedValue(expected);

      const result = await controller.bulkUpdateWorkingHours(dto, mockUser);

      expect(serviceMock.bulkUpdateWorkingHours).toHaveBeenCalledWith(dto);
      expect(result).toBe(expected);
    });

    it('refuses a doctor who changes the hours of a colleague', () => {
      expect(() =>
        controller.bulkUpdateWorkingHours(
          { doctorId: 'doc-456', items: [] },
          staffUser('DOCTOR', { id: 'doc-123' }),
        ),
      ).toThrow(ApiException);
      expect(serviceMock.bulkUpdateWorkingHours).not.toHaveBeenCalled();
    });
  });
});
