import { Injectable } from '@nestjs/common';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { FamilyService } from 'src/modules/access/family.service';
import { MyAppointmentsService } from './my-appointments.service';
import { MyVisitsService } from './my-visits.service';

const DAY_MS = 86_400_000;
const FEW = 3;
/** A return visit is pointed out this many days before. */
const FOLLOW_UP_SOON = 7;

/** The first page: what matters now, for the whole family. */
@Injectable()
export class MyHomeService {
  constructor(
    private readonly family: FamilyService,
    private readonly appointments: MyAppointmentsService,
    private readonly visits: MyVisitsService,
  ) {}

  async home(user: AuthUser) {
    const [people, { upcoming, followUps }, visits, medicines] =
      await Promise.all([
        this.family.members(user.id),
        this.appointments.list(user),
        this.visits.list(user),
        this.visits.medicines(user),
      ]);
    const soon = new Date(
      getClinicTodayUtc().getTime() + FOLLOW_UP_SOON * DAY_MS,
    );
    const finished = visits.filter((v) => v.isSigned && v.now === null);
    const own = people.find((p) => p.isSelf)?.id;
    return {
      people,
      here: visits.filter((v) => v.now !== null),
      upcoming: upcoming.slice(0, FEW),
      doctorAway: upcoming.filter((b) => b.isDoctorAway),
      replaced: medicines.replaced,
      news: visits.filter((v) => v.hasNews),
      followUps: followUps.filter((f) => f.followUpDate <= soon),
      recent: finished.slice(0, FEW),
      medicines: medicines.courses.filter((c) => c.isCurrent),
      vitals:
        visits.find((v) => v.patientProfileId === own && v.vitals !== null) ??
        null,
    };
  }
}
