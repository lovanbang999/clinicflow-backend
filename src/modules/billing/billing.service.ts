import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import { formatSequenceCode } from 'src/common/utils/code.util';
import { getClinicCompactDateString } from 'src/common/utils/date.util';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_FINANCE_REPOSITORY,
  IFinanceRepository,
} from 'src/core/database/interfaces/finance.repository.interface';
import { SequenceService } from 'src/core/database/sequence.service';

@Injectable()
export class BillingService {
  constructor(
    @Inject(I_FINANCE_REPOSITORY)
    private readonly financeRepository: IFinanceRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    private readonly sequenceService: SequenceService,
  ) {}

  /** The fee agreed with a booking. It becomes a charge when the patient comes. */
  async createFeeInvoice(bookingId: string, notes?: string): Promise<void> {
    const booking =
      await this.bookingRepository.findBookingForInvoiceCreation(bookingId);
    if (!booking) {
      throw new ApiException('BOOKING.NOT_FOUND');
    }

    // Invoice number: INV-YYYYMMDD-XXXX
    const prefix = `INV-${getClinicCompactDateString()}-`;
    const count = await this.sequenceService.generateNextSequence(prefix);

    await this.financeRepository.createFeeInvoice({
      bookingId,
      patientProfileId: booking.patientProfileId,
      invoiceNumber: formatSequenceCode(prefix, count),
      notes,
      service: booking.service && {
        id: booking.service.id,
        name: booking.service.name,
        price: Number(booking.service.price ?? 0),
      },
    });
  }
}
