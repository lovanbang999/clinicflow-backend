import { PublicDoctorResult } from './user.repository.interface';

export const I_STAFF_REPOSITORY = 'IStaffRepository';

export interface IStaffRepository {
  findPublicDoctors(
    serviceId?: string,
    page?: number,
    limit?: number,
  ): Promise<[PublicDoctorResult[], number]>;
}
