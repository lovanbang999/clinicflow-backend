import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable, Logger } from '@nestjs/common';
import { AuthService } from 'src/modules/auth/auth.service';
import {
  AuthenticatedSocket,
  attachSocketAuthMiddleware,
} from 'src/modules/auth/utils/socket-auth.util';
import { redact } from 'src/common/permissions/data-classes';
import {
  hasPermission,
  permissionsBesidesDoctor,
} from 'src/common/permissions/permissions';
import { getWebSocketCorsOptions } from 'src/config/cors.config';

@WebSocketGateway({
  cors: getWebSocketCorsOptions(),
  namespace: '/queue',
})
@Injectable()
export class QueueGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  @WebSocketServer()
  server: Server;

  private logger: Logger = new Logger('QueueGateway');

  constructor(private readonly authService: AuthService) {}

  afterInit(server: Server) {
    attachSocketAuthMiddleware(
      server,
      this.authService,
      this.logger,
      'QueueGateway',
    );
  }

  handleConnection(client: Socket) {
    const authSocket = client as AuthenticatedSocket;
    const user = authSocket.data?.user;
    if (user) {
      this.logger.debug(`Client connected: ${client.id}, User: ${user.id}`);
    } else {
      this.logger.warn(`Client connected without user data: ${client.id}`);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Client disconnected: ${client.id}`);
  }

  /**
   * Client explicitly joining a doctor's socket room to receive live queue updates.
   */
  @SubscribeMessage('joinDoctorRoom')
  handleJoinDoctorRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ) {
    const bodyObj = body as Record<string, unknown> | null | undefined;
    const doctorId =
      typeof body === 'string'
        ? body
        : typeof bodyObj?.doctorId === 'string'
          ? bodyObj.doctorId
          : typeof bodyObj?.id === 'string'
            ? bodyObj.id
            : undefined;
    this.logger.log(
      `Received joinDoctorRoom request from client ${client.id} with body: ${JSON.stringify(body)} (parsed doctorId: ${doctorId})`,
    );

    if (!doctorId) {
      this.logger.warn(`joinDoctorRoom failed: doctorId is empty`);
      return { event: 'error', data: 'Missing doctor ID' };
    }

    const authSocket = client as AuthenticatedSocket;
    const user = authSocket.data.user;
    if (!user) {
      this.logger.warn(
        `joinDoctorRoom failed: client ${client.id} has no authenticated user`,
      );
      return { event: 'error', data: 'Unauthorized' };
    }

    // A doctor without another role in the waiting room sees only their own queue
    const mayJoin =
      user.id === doctorId
        ? hasPermission(user, 'queue.read')
        : permissionsBesidesDoctor(user).includes('queue.read');
    if (!mayJoin) {
      this.logger.warn(
        `joinDoctorRoom failed: ${user.id} tried to join room for doctor ${doctorId}`,
      );
      return { event: 'error', data: 'Forbidden: not your queue' };
    }

    const roomName = `doctor_${doctorId}`;
    void client.join(roomName);
    this.logger.log(
      `Client ${client.id} (User: ${user.id}) successfully joined room: ${roomName}`,
    );
    return { event: 'roomJoined', data: roomName };
  }

  /**
   * Client leaving a doctor's socket room.
   */
  @SubscribeMessage('leaveDoctorRoom')
  handleLeaveDoctorRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ) {
    const bodyObj = body as Record<string, unknown> | null | undefined;
    const doctorId =
      typeof body === 'string'
        ? body
        : typeof bodyObj?.doctorId === 'string'
          ? bodyObj.doctorId
          : typeof bodyObj?.id === 'string'
            ? bodyObj.id
            : undefined;
    if (!doctorId) return;
    const roomName = `doctor_${doctorId}`;
    void client.leave(roomName);
    this.logger.log(`Client ${client.id} left room ${roomName}`);
    return { event: 'roomLeft', data: roomName };
  }

  /**
   * Tells everybody watching this doctor's queue. The front desk watches too,
   * so whatever is not for everybody is left out; clients read it by API.
   */
  broadcastQueueUpdate(
    doctorId: string,
    type: 'CHECK_IN' | 'PROMOTED' | 'NO_SHOW' | 'UPDATE',
    data: unknown,
  ) {
    const roomName = `doctor_${doctorId}`;
    this.logger.log(
      `Broadcasting queueUpdated event to room: ${roomName} (type: ${type}, doctorId: ${doctorId})`,
    );
    this.server.to(roomName).emit('queueUpdated', {
      type,
      doctorId,
      data: redact(data, []),
    });
  }
}
