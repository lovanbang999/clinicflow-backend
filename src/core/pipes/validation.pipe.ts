import {
  BadRequestException,
  Injectable,
  ValidationError,
  ValidationPipe as NestValidationPipe,
} from '@nestjs/common';
import { getMetadataStorage } from 'class-validator';
import { ErrorParams } from 'src/common/exceptions/api.exception';
import type { FieldError } from 'src/common/interfaces/api-response.interface';

/** `isEmail` becomes `VALIDATION.IS_EMAIL`. */
function ruleCode(rule: string): string {
  return `VALIDATION.${rule.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase()}`;
}

/** The limits of a rule, so the interface can say "at least 6". */
function ruleParams(error: ValidationError, rule: string) {
  if (!error.target) return undefined;
  const limits = getMetadataStorage()
    .getTargetValidationMetadatas(error.target.constructor, '', false, false)
    .find((m) => m.propertyName === error.property && m.name === rule)
    ?.constraints?.filter((c): c is number => typeof c === 'number');
  if (!limits?.length) return undefined;
  const params: ErrorParams = { limit: limits[0] };
  if (limits.length > 1) params.max = limits[1];
  return params;
}

function fieldErrors(errors: ValidationError[], parent = ''): FieldError[] {
  return errors.flatMap((error) => {
    const field = `${parent}${error.property}`;
    const own = Object.keys(error.constraints ?? {}).map((rule) => {
      const params = ruleParams(error, rule);
      return { field, code: ruleCode(rule), ...(params && { params }) };
    });
    return [...own, ...fieldErrors(error.children ?? [], `${field}.`)];
  });
}

function messages(errors: ValidationError[]): string[] {
  return errors.flatMap((error) => [
    ...Object.values(error.constraints ?? {}),
    ...messages(error.children ?? []),
  ]);
}

@Injectable()
export class ValidationPipe extends NestValidationPipe {
  constructor() {
    super({
      whitelist: true, // Strip properties that don't have decorators
      forbidNonWhitelisted: true, // Throw error if non-whitelisted properties are present
      transform: true, // Transform payloads to DTO instances
      transformOptions: {
        enableImplicitConversion: true, // Auto-convert types (string to number, etc.)
      },
      // ruleParams needs the object to find the limits. It is never sent out
      validationError: { target: true },
      exceptionFactory: (errors) =>
        new BadRequestException({
          messageCode: 'VALIDATION.FAILED',
          message: messages(errors).join(', '),
          errors: fieldErrors(errors),
        }),
    });
  }
}
