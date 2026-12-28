import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Public } from 'src/common/decorators/public.decorator';
import {
  AllowTemporaryPassword,
  RequirePermission,
} from 'src/common/permissions/require-permission.decorator';
import { patientUser, staffUser } from 'src/common/testing/auth-user';
import type { AuthUser } from 'src/common/types/express';
import { PermissionsGuard } from './permissions.guard';

class Endpoints {
  @RequirePermission('invoice.read', 'care.self')
  invoice() {}

  @Public()
  open() {}

  @RequirePermission('account.self')
  @AllowTemporaryPassword()
  changePassword() {}

  forgotten() {}
}

describe('PermissionsGuard', () => {
  const guard = new PermissionsGuard(new Reflector());
  const call = (endpoint: keyof Endpoints, user?: AuthUser) =>
    guard.canActivate({
      getHandler: () => Endpoints.prototype[endpoint],
      getClass: () => Endpoints,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext);
  const refusal = (code: string) =>
    expect.objectContaining({
      response: expect.objectContaining({ messageCode: code }) as unknown,
    }) as Error;

  it('lets in whoever holds one of the permissions', () => {
    expect(call('invoice', staffUser('CASHIER'))).toBe(true);
    expect(call('invoice', patientUser())).toBe(true);
    expect(call('invoice', staffUser(['NURSE', 'CASHIER']))).toBe(true);
    expect(() => call('invoice', staffUser('NURSE'))).toThrow(
      refusal('AUTH.PERMISSION_DENIED'),
    );
  });

  it('refuses everybody at an endpoint that declares nothing', () => {
    expect(() =>
      call('forgotten', staffUser(['OWNER', 'CLINICAL_LEAD'])),
    ).toThrow();
  });

  it('lets anybody into a public endpoint', () => {
    expect(call('open')).toBe(true);
  });

  it('opens nothing but the password change with a temporary password', () => {
    const user = staffUser('CASHIER', { isPasswordTemp: true });
    expect(() => call('invoice', user)).toThrow();
    expect(call('changePassword', user)).toBe(true);
  });
});
