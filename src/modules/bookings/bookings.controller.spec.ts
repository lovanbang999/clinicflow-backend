import { patientUser } from 'src/common/testing/auth-user';
import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { CancelBookingDto } from './dto/cancel-booking.dto';

describe('BookingsController', () => {
  let controller: BookingsController;
  let serviceMock: Record<string, jest.Mock>;

  const mockUser = patientUser({ id: 'u-1', email: 'test@example.com' });

  beforeEach(async () => {
    serviceMock = {
      create: jest.fn(),
      createByReceptionist: jest.fn(),
      findMyPatients: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      checkIn: jest.fn(),
      updateStatus: jest.fn(),
      markNoShow: jest.fn(),
      cancelBooking: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BookingsController],
      providers: [
        {
          provide: BookingsService,
          useValue: serviceMock,
        },
      ],
    }).compile();

    controller = module.get<BookingsController>(BookingsController);
  });

  it('getMyPatients should delegate to bookingsService.findMyPatients', async () => {
    serviceMock.findMyPatients.mockResolvedValue([]);
    const result = await controller.getMyPatients(mockUser, 'test', '1', '20');
    expect(result).toEqual([]);
    expect(serviceMock.findMyPatients).toHaveBeenCalledWith('u-1', {
      search: 'test',
      page: 1,
      limit: 20,
    });
  });

  it('checkIn should delegate to bookingsService.checkIn with id and userId', async () => {
    serviceMock.checkIn.mockResolvedValue({ success: true });
    const result = await controller.checkIn('b-1', mockUser);
    expect(result).toEqual({ success: true });
    expect(serviceMock.checkIn).toHaveBeenCalledWith('b-1', 'u-1');
  });

  it('markNoShow should delegate to bookingsService.markNoShow', async () => {
    serviceMock.markNoShow.mockResolvedValue({ success: true });
    const result = await controller.markNoShow('b-1', mockUser);
    expect(result).toEqual({ success: true });
    expect(serviceMock.markNoShow).toHaveBeenCalledWith('b-1', 'u-1', mockUser);
  });

  it('cancelBooking should delegate to bookingsService.cancelBooking', async () => {
    const dto: CancelBookingDto = { reason: 'feeling better' };
    serviceMock.cancelBooking.mockResolvedValue({ success: true });
    const result = await controller.cancelBooking('b-1', dto, mockUser);
    expect(result).toEqual({ success: true });
    expect(serviceMock.cancelBooking).toHaveBeenCalledWith(
      'b-1',
      'u-1',
      'feeling better',
      mockUser,
    );
  });

  it('should propagate BadRequestException from checkIn service', async () => {
    serviceMock.checkIn.mockRejectedValue(
      new BadRequestException('Cannot check in'),
    );
    await expect(controller.checkIn('b-1', mockUser)).rejects.toThrow(
      BadRequestException,
    );
  });
});
