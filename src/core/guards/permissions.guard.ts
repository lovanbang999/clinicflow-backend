import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { IS_PUBLIC_KEY } from 'src/common/decorators/public.decorator';
import { ApiException } from 'src/common/exceptions/api.exception';
import { hasPermission, Permission } from 'src/common/permissions/permissions';
import {
  ALLOW_TEMPORARY_PASSWORD_KEY,
  PERMISSIONS_KEY,
} from 'src/common/permissions/require-permission.decorator';
import { RequestWithUser } from 'src/common/types/express';

/**
 * Runs for every endpoint, after JwtAuthGuard. An endpoint with neither
 * @RequirePermission nor @Public is refused, so forgetting it is never a leak.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const read = <T>(key: string) =>
      this.reflector.getAllAndOverride<T | undefined>(key, [
        context.getHandler(),
        context.getClass(),
      ]);

    if (read<boolean>(IS_PUBLIC_KEY)) return true;

    const { user } = context.switchToHttp().getRequest<RequestWithUser>();
    if (user?.isPasswordTemp && !read<boolean>(ALLOW_TEMPORARY_PASSWORD_KEY)) {
      throw new ApiException(
        MessageCodes.PASSWORD_CHANGE_REQUIRED,
        'Change the temporary password first',
        HttpStatus.FORBIDDEN,
      );
    }

    const anyOf = read<Permission[]>(PERMISSIONS_KEY);
    if (!anyOf || !hasPermission(user, ...anyOf)) {
      throw new ApiException(
        MessageCodes.PERMISSION_DENIED,
        'You are not allowed to do this',
        HttpStatus.FORBIDDEN,
      );
    }
    return true;
  }
}
