import type { AccountType, StaffRole } from '@prisma/client';
import type { Permission } from '../permissions/permissions';

export {};

declare global {
  namespace Express {
    interface User {
      id: string;
      email: string | null;
      fullName: string;
      accountType: AccountType;
      roles: StaffRole[];
      permissions: Permission[];
      isPasswordTemp: boolean;
      /** Where the request came from, for the access log. */
      ip?: string;
      userAgent?: string;
    }

    interface Request {
      user?: Express.User;
    }
  }
}

export type AuthUser = Express.User;

export type RequestWithUser = Request & { user?: AuthUser };
