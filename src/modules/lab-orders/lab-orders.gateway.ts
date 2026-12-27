import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthService } from 'src/modules/auth/auth.service';
import {
  AuthenticatedSocket,
  attachSocketAuthMiddleware,
} from 'src/modules/auth/utils/socket-auth.util';
import { getWebSocketCorsOptions } from 'src/config/cors.config';

const LAB_ROOM = 'lab_technicians';
const ALLOWED_LAB_STAFF_ROLES = new Set<UserRole>([
  UserRole.TECHNICIAN,
  UserRole.DOCTOR,
  UserRole.ADMIN,
  UserRole.RECEPTIONIST,
]);

@WebSocketGateway({
  cors: getWebSocketCorsOptions(),
  namespace: '/lab-orders',
})
@Injectable()
export class LabOrdersGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(LabOrdersGateway.name);

  constructor(@Optional() private readonly authService?: AuthService) {}

  afterInit(server: Server) {
    if (!this.authService) {
      this.logger.warn(
        'AuthService not provided to LabOrdersGateway; skipping auth middleware.',
      );
      return;
    }
    attachSocketAuthMiddleware(
      server,
      this.authService,
      this.logger,
      'LabOrdersGateway',
    );
  }

  handleConnection(client: Socket) {
    this.logger.debug(`Lab client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Lab client disconnected: ${client.id}`);
  }

  /** KTV joins the shared lab room to receive all new lab order events */
  @SubscribeMessage('joinLabRoom')
  handleJoinLabRoom(@ConnectedSocket() client: Socket) {
    const user = (client as AuthenticatedSocket).data?.user;
    if (!user || !ALLOWED_LAB_STAFF_ROLES.has(user.role)) {
      this.logger.warn(
        `Unauthorized joinLabRoom attempt by client ${client.id}`,
      );
      return { event: 'error', data: 'Forbidden' };
    }

    void client.join(LAB_ROOM);
    this.logger.debug(`Client ${client.id} joined ${LAB_ROOM}`);
    return { event: 'labRoomJoined', data: LAB_ROOM };
  }

  /** Doctor joins a booking-specific room to receive lab result notifications */
  @SubscribeMessage('joinBookingLabRoom')
  handleJoinBookingLabRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() bookingId: string,
  ) {
    const user = (client as AuthenticatedSocket).data?.user;
    if (!user || !ALLOWED_LAB_STAFF_ROLES.has(user.role)) {
      this.logger.warn(
        `Unauthorized joinBookingLabRoom attempt by client ${client.id}`,
      );
      return { event: 'error', data: 'Forbidden' };
    }

    if (!bookingId) return;
    const room = `lab_booking_${bookingId}`;
    void client.join(room);
    this.logger.debug(`Client ${client.id} joined booking lab room ${room}`);
    return { event: 'bookingLabRoomJoined', data: room };
  }

  /** Doctor leaves a booking-specific room */
  @SubscribeMessage('leaveBookingLabRoom')
  handleLeaveBookingLabRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() bookingId: string,
  ) {
    if (!bookingId) return;
    const room = `lab_booking_${bookingId}`;
    void client.leave(room);
    this.logger.debug(`Client ${client.id} left booking lab room ${room}`);
    return { event: 'bookingLabRoomLeft', data: room };
  }

  /**
   * Broadcast to all connected technicians that new lab orders are ready.
   * Called by BillingService after a LAB invoice is PAID.
   */
  broadcastNewLabOrder(payload: {
    labOrderIds: string[];
    patientName: string;
    invoiceId: string;
  }) {
    this.server.to(LAB_ROOM).emit('newLabOrder', payload);
    this.logger.debug(
      `Broadcast newLabOrder to ${LAB_ROOM}: ${payload.labOrderIds.join(', ')}`,
    );
  }

  /**
   * Broadcast to the doctor viewing a specific booking that a lab result is ready.
   * Called by LabOrdersService after a technician submits a result.
   */
  broadcastLabResultCompleted(
    bookingId: string,
    payload: { labOrderId: string; testName: string },
  ) {
    const room = `lab_booking_${bookingId}`;
    this.server.to(room).emit('labResultCompleted', payload);
    this.logger.debug(
      `Broadcast labResultCompleted to ${room}: ${payload.labOrderId}`,
    );
  }
}
