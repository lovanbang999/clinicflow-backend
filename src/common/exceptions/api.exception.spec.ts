import { execSync } from 'child_process';
import { HttpStatus } from '@nestjs/common';
import { ApiException } from './api.exception';
import { ERRORS } from './errors';

describe('ApiException', () => {
  it('takes the status and the English text from the list', () => {
    const error = new ApiException('BOOKING.NOT_FOUND');

    expect(error.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(error.getResponse()).toEqual({
      messageCode: 'BOOKING.NOT_FOUND',
      message: 'Booking not found',
    });
  });

  it('passes the values for the translation on', () => {
    const error = new ApiException('QUEUE.FULL', { max: 20 });

    expect(error.getResponse()).toMatchObject({ params: { max: 20 } });
  });

  it('tells the log which error it was, without the values', () => {
    const error = new ApiException('PATIENT.SAME_PHONE', {
      fullName: 'Nguyen Van A',
    });

    expect(error.message).toBe(
      'PATIENT.SAME_PHONE: This phone number is already registered',
    );
    expect(error.stack).toContain('PATIENT.SAME_PHONE');
    expect(error.stack).not.toContain('Nguyen Van A');
  });
});

describe('ERRORS', () => {
  it('holds nothing that no code uses', () => {
    const source = execSync(
      'grep -rhoE "\'[A-Z][A-Z0-9_]*(\\.[A-Z0-9_]+)+\'" src --include=*.ts --exclude=*.spec.ts --exclude-dir=errors',
      { encoding: 'utf8' },
    );
    const used = new Set(source.split('\n').map((code) => code.slice(1, -1)));

    expect(Object.keys(ERRORS).filter((code) => !used.has(code))).toEqual([]);
  });
});
