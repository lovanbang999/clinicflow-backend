import { Day } from 'src/common/dto/fields';

export class PeriodDto {
  @Day()
  from: string;

  @Day()
  to: string;
}
