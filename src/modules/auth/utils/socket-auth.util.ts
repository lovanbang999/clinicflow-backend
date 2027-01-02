import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { AuthService } from '../auth.service';
import type { AuthUser } from 'src/common/types/express';

export interface AuthenticatedSocket extends Socket {
  data: {
    user?: AuthUser;
  };
}

export function attachSocketAuthMiddleware(
  server: Server,
  authService: AuthService,
  logger: Logger,
  gatewayName: string,
): void {
  server.use((socket, next) => {
    void (async () => {
      try {
        const auth = socket.handshake.auth as
          | Record<string, unknown>
          | undefined;
        const authHeader = socket.handshake.headers?.authorization;
        const token =
          typeof auth?.token === 'string'
            ? auth.token
            : typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
              ? authHeader.slice(7).trim()
              : undefined;

        if (!token) {
          return next(new Error('Unauthorized: No token provided'));
        }

        const payload = await authService.verifyAccessToken(token);
        const user = await authService.getAuthUser(payload.sub);
        if (user.isPasswordTemp) {
          return next(new Error('Unauthorized: change the password first'));
        }

        const authSocket = socket as AuthenticatedSocket;
        authSocket.data = authSocket.data || {};
        authSocket.data.user = user;
        next();
      } catch (e) {
        logger.warn(
          `[${gatewayName}] Socket handshake rejected for client ${socket.id}: ${
            e instanceof Error ? e.message : 'Unauthorized'
          }`,
        );
        next(new Error('Unauthorized'));
      }
    })();
  });

  logger.log(
    `${gatewayName} initialized with Socket.IO authentication middleware.`,
  );
}
