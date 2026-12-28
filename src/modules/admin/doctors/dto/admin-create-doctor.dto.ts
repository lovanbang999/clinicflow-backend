import { OmitType } from '@nestjs/swagger';
import { CreateStaffDto } from 'src/modules/users/dto/create-staff.dto';

export class AdminCreateDoctorDto extends OmitType(CreateStaffDto, [
  'roles',
] as const) {}
