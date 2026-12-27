import { Injectable, Logger } from '@nestjs/common';
import { Booking, BookingPriority, BookingSource } from '@prisma/client';
import { CreateBookingDto } from 'src/modules/bookings/dto/create-booking.dto';
import { BookingCreationService } from 'src/modules/bookings/services/booking-creation.service';
import { isValidUuid } from '../ai.provider';

@Injectable()
export class BookingTool {
  private readonly logger = new Logger(BookingTool.name);

  constructor(
    private readonly bookingCreationService: BookingCreationService,
  ) {}

  async execute(args: {
    patientProfileId: string;
    userId: string;
    doctorId: string;
    serviceId?: string;
    slotId?: string;
    date: string;
    startTime: string;
    endTime?: string;
  }) {
    const { patientProfileId, userId, doctorId, serviceId, date, startTime } =
      args;

    if (!isValidUuid(patientProfileId)) {
      return {
        status: 'error',
        error: true,
        message:
          'SYSTEM_INSTRUCTION: patientProfileId không hợp lệ hoặc bị thiếu. Hãy yêu cầu bệnh nhân đăng nhập hoặc cung cấp hồ sơ.',
      };
    }

    if (!isValidUuid(doctorId)) {
      return {
        status: 'error',
        error: true,
        message:
          'SYSTEM_INSTRUCTION: doctorId bị thiếu hoặc không hợp lệ (không phải UUID). BẠN KHÔNG ĐƯỢC TỰ ĐIỀN TÊN BÁC SĨ VÀO ĐÂY. Hãy gọi [getDoctorInfo] để lấy UUID chính xác của bác sĩ trước khi gọi lại tool này.',
      };
    }

    if (!isValidUuid(serviceId)) {
      return {
        status: 'error',
        error: true,
        message:
          'SYSTEM_INSTRUCTION: serviceId bị thiếu hoặc không hợp lệ. Hãy gọi [getSpecialtyBySymptoms] hoặc [getDoctorInfo] để lấy serviceId hợp lệ.',
      };
    }

    const createDto = {
      patientProfileId,
      doctorId,
      ...(isValidUuid(serviceId) ? { serviceId } : {}),
      bookingDate: date,
      startTime,
      isPreBooked: true,
      source: BookingSource.ONLINE,
      priority: BookingPriority.NORMAL,
    } as unknown as CreateBookingDto;

    try {
      const result = (await this.bookingCreationService.create(
        createDto,
        userId,
      )) as Booking;

      if (!result?.id) {
        return {
          status: 'error',
          error: true,
          message: 'Tạo lịch khám thất bại: hệ thống không trả về dữ liệu.',
        };
      }

      return {
        status: 'success',
        bookingId: result.id,
        bookingCode: result.bookingCode,
        message: 'Đặt lịch thành công',
        details: {
          id: result.id,
          bookingDate: result.bookingDate,
          startTime: result.startTime,
          endTime: result.endTime,
          status: result.status,
        },
      };
    } catch (error) {
      this.logger.error('BookingTool.execute failed:', error);
      const err = error as {
        message?: string;
        response?: {
          message?: string | string[];
          messageCode?: string;
          errorCode?: string;
          errorMessage?: string;
        };
      };

      const detail =
        (Array.isArray(err?.response?.message)
          ? err.response.message.join(', ')
          : err?.response?.message) ||
        err?.message ||
        'Lỗi không xác định';

      const errorCode =
        err?.response?.messageCode || err?.response?.errorCode || '';

      const isDuplicate =
        errorCode.includes('DUPLICATE') ||
        (typeof detail === 'string' &&
          detail.toLowerCase().includes('already has an active booking'));

      const isConflict =
        !isDuplicate &&
        typeof detail === 'string' &&
        (detail.toLowerCase().includes('conflict') ||
          detail.toLowerCase().includes('không còn trống') ||
          detail.toLowerCase().includes('full') ||
          detail.toLowerCase().includes('slot') ||
          detail.toLowerCase().includes('booked'));

      if (isDuplicate) {
        return {
          status: 'error',
          error: true,
          isDuplicate: true,
          message:
            'Bệnh nhân đã có lịch hẹn với bác sĩ này vào ngày đó. Hãy gọi [getMyBookings] để hiển thị lịch hẹn hiện tại, rồi hỏi bệnh nhân có muốn chọn bác sĩ khác hoặc ngày khác không.',
        };
      }

      return {
        status: 'error',
        error: true,
        slotUnavailable: isConflict,
        message: isConflict
          ? `Khung giờ này vừa được bệnh nhân khác đặt. Hãy gọi lại [getAvailableSlots] to lấy danh sách lịch trống mới nhất rồi cho bệnh nhân chọn lại.`
          : `Đặt lịch thất bại: ${detail}. Vui lòng thử lại hoặc đặt lịch tại quầy.`,
      };
    }
  }
}
