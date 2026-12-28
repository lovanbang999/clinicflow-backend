import type { AuthUser } from 'src/common/types/express';
import { patientUser, staffUser } from 'src/common/testing/auth-user';
import { NotificationsGateway } from './notifications.gateway';
import { StaffRole } from '@prisma/client';

describe('NotificationsGateway', () => {
  let gateway: NotificationsGateway;
  let mockServer: { to: jest.Mock };
  let mockRoom: { emit: jest.Mock };

  beforeEach(() => {
    gateway = new NotificationsGateway();
    mockRoom = { emit: jest.fn() };
    mockServer = { to: jest.fn().mockReturnValue(mockRoom) };
    gateway.server = mockServer as never;
  });

  describe('sendToUser', () => {
    it('should emit newNotification to the correct user room', () => {
      const payload = { id: 'n1', message: 'Test' };

      gateway.sendToUser('user-abc', payload);

      expect(mockServer.to).toHaveBeenCalledWith('user_user-abc');
      expect(mockRoom.emit).toHaveBeenCalledWith('newNotification', payload);
    });

    it('should build the room name using user_ prefix', () => {
      gateway.sendToUser('uuid-999', { message: 'hello' });

      expect(mockServer.to).toHaveBeenCalledWith('user_uuid-999');
    });
  });

  describe('broadcastToRole', () => {
    it('should emit newNotification to the correct role room', () => {
      const payload = { id: 'n2', message: 'Role broadcast' };

      gateway.broadcastToRole(StaffRole.DOCTOR, payload);

      expect(mockServer.to).toHaveBeenCalledWith('role_DOCTOR');
      expect(mockRoom.emit).toHaveBeenCalledWith('newNotification', payload);
    });

    it('should use the role string as room suffix', () => {
      gateway.broadcastToRole(StaffRole.OWNER, { message: 'admin event' });

      expect(mockServer.to).toHaveBeenCalledWith('role_OWNER');
    });
  });

  describe('handleAuthenticate', () => {
    let mockClient: {
      join: jest.Mock;
      id: string;
      data?: { user?: AuthUser };
    };

    beforeEach(() => {
      mockClient = {
        join: jest.fn().mockResolvedValue(undefined),
        id: 'socket-1',
      };
    });

    it('should reject unauthenticated socket without verified user data', () => {
      const result = gateway.handleAuthenticate(mockClient as never);

      expect(result).toEqual({ event: 'error', data: 'Unauthorized' });
      expect(mockClient.join).not.toHaveBeenCalled();
    });

    it('should join verified user room and return authenticated event', () => {
      mockClient.data = { user: patientUser({ id: 'u-1' }) };
      const result = gateway.handleAuthenticate(mockClient as never);

      expect(mockClient.join).toHaveBeenCalledWith(['user_u-1']);
      expect(result).toEqual({
        event: 'authenticated',
        data: { userId: 'u-1', roles: [] },
      });
    });

    it('should join verified user room and a room per role', () => {
      mockClient.data = {
        user: staffUser(['RECEPTIONIST', 'CASHIER'], { id: 'u-2' }),
      };
      const result = gateway.handleAuthenticate(mockClient as never);

      expect(mockClient.join).toHaveBeenCalledWith([
        'user_u-2',
        'role_RECEPTIONIST',
        'role_CASHIER',
      ]);
      expect(result).toEqual({
        event: 'authenticated',
        data: { userId: 'u-2', roles: ['RECEPTIONIST', 'CASHIER'] },
      });
    });
  });

  describe('lifecycle hooks', () => {
    it('should not throw on handleConnection', () => {
      expect(() =>
        gateway.handleConnection({ id: 'socket-x' } as never),
      ).not.toThrow();
    });

    it('should not throw on handleDisconnect', () => {
      expect(() =>
        gateway.handleDisconnect({ id: 'socket-y' } as never),
      ).not.toThrow();
    });
  });
});
