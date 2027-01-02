import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { MyAppointmentsService } from 'src/modules/patient-area/my-appointments.service';
import { SlotsService } from 'src/modules/schedules/services/slots.service';
import { ServicesService } from 'src/modules/services/services.service';
import type { ToolDeclaration } from './assistant-providers';

/** A free time the reader can press. Booking itself happens on the booking page. */
export interface OfferedTime {
  doctorId: string;
  doctorName: string;
  date: string;
  startTime: string;
}

export interface ToolResult {
  /** For the model. */
  result: unknown;
  /** For the screen. */
  times?: OfferedTime[];
}

/** Paid as the fee of the doctor, not as a service. */
const CONSULTATIONS = ['EXAMINATION', 'SPECIALIST'];

const MAX_TIMES = 6;
const MAX_DAYS = 3;

const declare = (
  name: string,
  description: string,
  properties: Record<string, unknown> = {},
  required: string[] = [],
): ToolDeclaration => ({
  type: 'function',
  function: {
    name,
    description,
    parameters: { type: 'object', properties, required },
  },
});

export const TOOLS: ToolDeclaration[] = [
  declare(
    'listDoctors',
    'All doctors: id, name, specialties in Vietnamese, consultation fee in VND.',
  ),
  declare(
    'listPrices',
    'Tests, scans and procedures with their price in VND. Names are in Vietnamese. What a consultation costs is in listDoctors.',
  ),
  declare(
    'findFreeTimes',
    'Free times of one doctor in the next 14 days, from the given day on.',
    {
      doctorId: { type: 'string', description: 'id from listDoctors' },
      date: { type: 'string', description: 'YYYY-MM-DD. Empty: from today' },
      from: { type: 'string', description: 'HH:mm, the earliest time wanted' },
      until: { type: 'string', description: 'HH:mm, the latest time wanted' },
    },
    ['doctorId'],
  ),
];

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Only what anybody may read on the public pages. Nothing here knows who asks. */
@Injectable()
export class AssistantTools {
  constructor(
    private readonly appointments: MyAppointmentsService,
    private readonly services: ServicesService,
    private readonly slots: SlotsService,
  ) {}

  async run(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    switch (name) {
      case 'listDoctors':
        return { result: await this.doctors() };
      case 'listPrices':
        return { result: await this.prices() };
      case 'findFreeTimes':
        return this.freeTimes(args);
      default:
        return { result: { error: 'There is no such tool' } };
    }
  }

  private async doctors() {
    const { doctors } = await this.appointments.options();
    return doctors.map(({ id, fullName, fee, doctorProfile }) => ({
      id,
      name: fullName,
      specialties: doctorProfile?.specialties ?? [],
      fee,
    }));
  }

  private async prices() {
    const services = await this.services.findAll({ isActive: true });
    return services
      .filter(({ category }) => !CONSULTATIONS.includes(category?.type ?? ''))
      .map(({ name, price }) => ({ name, price: Number(price) }));
  }

  private async freeTimes(args: Record<string, unknown>): Promise<ToolResult> {
    const doctorId = text(args.doctorId);
    const { doctors } = await this.appointments.options();
    const doctor = isUUID(doctorId) && doctors.find((d) => d.id === doctorId);
    if (!doctor)
      return { result: { error: 'Take the doctorId from listDoctors' } };

    const [start, from, until] = [args.date, args.from, args.until].map(text);
    const times: OfferedTime[] = [];
    let days = 0;
    for (const { date, isOpen } of doctor.days) {
      if (!isOpen || date < start) continue;
      const { availableSlots } = await this.slots.getAvailableSlots({
        doctorId,
        date,
      });
      const slots: { time: string; available: boolean }[] = availableSlots;
      const free = slots.filter(
        ({ time, available }) =>
          available && (!from || time >= from) && (!until || time <= until),
      );
      if (!free.length) continue;
      times.push(
        ...free.map(({ time }) => ({
          doctorId,
          doctorName: doctor.fullName,
          date,
          startTime: time,
        })),
      );
      if (times.length >= MAX_TIMES || ++days === MAX_DAYS) break;
    }
    const offered = times.slice(0, MAX_TIMES);
    return {
      times: offered,
      result: offered.length
        ? {
            shownAsButtons: offered.map(
              (time) => `${time.date} ${time.startTime}`,
            ),
          }
        : { message: 'No free time in the next 14 days with these wishes' },
    };
  }
}
