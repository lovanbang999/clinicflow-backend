import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import {
  Inject,
  Injectable,
  Logger,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { AuthService } from 'src/modules/auth/auth.service';
import {
  AuthenticatedSocket,
  attachSocketAuthMiddleware,
} from 'src/modules/auth/utils/socket-auth.util';
import { getWebSocketCorsOptions } from 'src/config/cors.config';

@WebSocketGateway({
  cors: getWebSocketCorsOptions(),
  namespace: '/notifications',
})
@Injectable()
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  @WebSocketServer()
  server: Server;

  private logger: Logger = new Logger('NotificationsGateway');

  constructor(
    @Optional()
    @Inject(forwardRef(() => AuthService))
    private readonly authService?: AuthService,
  ) {}

  afterInit(server: Server) {
    if (!this.authService) {
      this.logger.warn(
        'AuthService not provided to NotificationsGateway; skipping auth middleware.',
      );
      return;
    }
    attachSocketAuthMiddleware(
      server,
      this.authService,
      this.logger,
      'NotificationsGateway',
    );
  }

  handleConnection(client: Socket) {
    const user = (client as AuthenticatedSocket).data?.user;
    if (!user) {
      this.logger.warn(
        `Unauthenticated client attempted to connect to notifications: ${client.id}`,
      );
      return;
    }

    const rooms = this.roomsOf(user);
    void client.join(rooms);
    this.logger.debug(
      `Client ${client.id} connected to notifications and joined ${rooms.join(', ')}`,
    );
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Client disconnected from notifications: ${client.id}`);
  }

  /**
   * Client joins their own private room and role-based room using verified JWT identity.
   * Client-supplied userId/role payloads are intentionally ignored to prevent room spoofing.
   */
  @SubscribeMessage('authenticate')
  handleAuthenticate(@ConnectedSocket() client: Socket) {
    const user = (client as AuthenticatedSocket).data?.user;
    if (!user?.id) {
      return { event: 'error', data: 'Unauthorized' };
    }

    const rooms = this.roomsOf(user);
    void client.join(rooms);
    this.logger.debug(`User ${user.id} joined ${rooms.join(', ')}`);
    return {
      event: 'authenticated',
      data: { userId: user.id, roles: user.roles },
    };
  }

  private roomsOf(user: { id: string; roles: StaffRole[] }): string[] {
    return [`user_${user.id}`, ...user.roles.map((role) => `role_${role}`)];
  }

  /**
   * Send a real-time notification to a specific user
   */
  sendToUser(userId: string, notification: any) {
    const roomName = `user_${userId}`;
    this.server.to(roomName).emit('newNotification', notification);
    this.logger.debug(`Sent real-time notification to user ${userId}`);
  }

  /**
   * Broadcast a notification to all users of a specific role
   */
  broadcastToRole(role: StaffRole, notification: any) {
    const roomName = `role_${role}`;
    this.server.to(roomName).emit('newNotification', notification);
    this.logger.debug(`Broadcasted real-time notification to role ${role}`);
  }
}
