import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, Length, Min, ValidateNested } from 'class-validator';
import { ValidationPipe } from './validation.pipe';

class Item {
  @IsInt()
  @Min(1)
  quantity: number;
}

class Order {
  @IsEmail()
  email: string;

  @Length(2, 10)
  name: string;

  @ValidateNested({ each: true })
  @Type(() => Item)
  items: Item[];
}

describe('ValidationPipe', () => {
  it('names the field and the broken rule, with its limits', async () => {
    const error: BadRequestException = await new ValidationPipe()
      .transform(
        { email: 'x', name: 'a', items: [{ quantity: 0 }], extra: 1 },
        { type: 'body', metatype: Order },
      )
      .catch((e: BadRequestException) => e);

    const body = error.getResponse() as {
      messageCode: string;
      errors: object[];
    };
    expect(body.messageCode).toBe('VALIDATION.FAILED');
    expect(body.errors).toEqual(
      expect.arrayContaining([
        { field: 'email', code: 'VALIDATION.IS_EMAIL' },
        {
          field: 'name',
          code: 'VALIDATION.IS_LENGTH',
          params: { limit: 2, max: 10 },
        },
        {
          field: 'items.0.quantity',
          code: 'VALIDATION.MIN',
          params: { limit: 1 },
        },
        { field: 'extra', code: 'VALIDATION.WHITELIST_VALIDATION' },
      ]),
    );
  });
});
