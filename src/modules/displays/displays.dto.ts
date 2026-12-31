import { Matches } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Text } from 'src/common/dto/fields';

export class NewScreenDto {
  @Text({ max: TEXT_LIMIT.SHORT, min: 2, description: 'Where it hangs' })
  name: string;
}

export class OpenScreenDto {
  @Matches(/^\d{8}$/)
  code: string;
}
