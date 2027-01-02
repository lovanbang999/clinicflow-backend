import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ArrayMaxSize,
} from 'class-validator';
import { TEXT_LIMIT } from '../constants/text-limit.const';

/** The checks nearly every field needs, in one line each. */
interface Options {
  optional?: boolean;
  description?: string;
}

const field = (
  { optional, description }: Options,
  api: { enum?: readonly unknown[]; type?: () => unknown; isArray?: boolean },
  ...rules: PropertyDecorator[]
) =>
  applyDecorators(
    (optional ? ApiPropertyOptional : ApiProperty)({
      description,
      ...api,
    } as Parameters<typeof ApiProperty>[0]),
    ...(optional ? [IsOptional()] : []),
    ...rules,
  );

const trim = Transform(({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value,
);

export const Text = ({
  max = TEXT_LIMIT.NOTE as number,
  min = 0,
  ...options
}: Options & { max?: number; min?: number } = {}) =>
  field(
    options,
    {},
    trim,
    IsString(),
    MaxLength(max),
    ...(options.optional ? [] : [IsNotEmpty()]),
    ...(min ? [MinLength(min)] : []),
  );

export const Id = (options: Options = {}) => field(options, {}, IsUUID());

export const Ids = (options: Options = {}) =>
  field(
    options,
    {},
    IsArray(),
    ArrayMaxSize(200),
    IsUUID(undefined, { each: true }),
  );

export const Yes = (options: Options = {}) => field(options, {}, IsBoolean());

export const Whole = ({
  min = 0,
  max = 1_000_000_000,
  ...options
}: Options & { min?: number; max?: number } = {}) =>
  field(options, {}, IsInt(), Min(min), Max(max));

export const OneOf = (values: readonly string[], options: Options = {}) =>
  field(options, { enum: values }, IsIn(values));

/** A calendar day, YYYY-MM-DD. */
export const Day = (options: Options = {}) =>
  field(options, {}, Matches(/^\d{4}-\d{2}-\d{2}$/), IsDateString());

/** A time of the day, HH:mm. */
export const Clock = (options: Options = {}) =>
  field(options, {}, Matches(/^([01]\d|2[0-3]):[0-5]\d$/));

export const dayOf = (text: string) => new Date(`${text}T00:00:00.000Z`);
