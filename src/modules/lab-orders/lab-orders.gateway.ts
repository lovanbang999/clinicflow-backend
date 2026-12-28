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
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { hasPermission } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { AuthService } from 'src/modules/auth/auth.service';
import {
  AuthenticatedSocket,
  attachSocketAuthMiddleware,
} from 'src/modules/auth/utils/socket-auth.util';
import { getWebSocketCorsOptions } from 'src/config/cors.config';

const LAB_ROOM = 'lab_technicians';
const BILLING_ROOM = 'billing';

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

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    private readonly patientAccess: PatientAccessService,
    @Optional() private readonly authService?: AuthService,
  ) {}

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
    const user = (client as AuthenticatedSocket).data?.user;
    if (hasPermission(user, 'invoice.read')) void client.join(BILLING_ROOM);
    this.logger.debug(`Lab client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`Lab client disconnected: ${client.id}`);
  }

  /** KTV joins the shared lab room to receive all new lab order events */
  @SubscribeMessage('joinLabRoom')
  handleJoinLabRoom(@ConnectedSocket() client: Socket) {
    const user = (client as AuthenticatedSocket).data?.user;
    if (!hasPermission(user, 'order.read')) {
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
  async handleJoinBookingLabRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() bookingId: string,
  ) {
    const user = (client as AuthenticatedSocket).data?.user;
    if (typeof bookingId !== 'string' || !bookingId) return;
    if (!(await this.mayFollow(user, bookingId))) {
      this.logger.warn(
        `Unauthorized joinBookingLabRoom attempt by client ${client.id}`,
      );
      return { event: 'error', data: 'Forbidden' };
    }

    const room = `lab_booking_${bookingId}`;
    void client.join(room);
    this.logger.debug(`Client ${client.id} joined booking lab room ${room}`);
    return { event: 'bookingLabRoomJoined', data: room };
  }

  private async mayFollow(
    user: AuthUser | undefined,
    bookingId: string,
  ): Promise<boolean> {
    if (!user) return false;
    const booking =
      await this.bookingRepository.findBookingPatientProfileId(bookingId);
    if (!booking) return false;
    const permissions = await this.patientAccess.permissionsOn(
      user,
      booking.patientProfileId,
    );
    return permissions.includes('order.read');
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

  /** Tells the cash desk that the invoices of a visit changed. */
  broadcastBillingRefresh(bookingId: string) {
    this.server.to(BILLING_ROOM).emit('billing_list_refresh', { bookingId });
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
