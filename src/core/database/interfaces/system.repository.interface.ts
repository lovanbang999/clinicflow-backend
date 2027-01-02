import { Notification, SystemConfig, Prisma } from '@prisma/client';

export const I_SYSTEM_REPOSITORY = 'ISystemRepository';

export interface ISystemRepository {
  createNotification(
    args: Prisma.NotificationCreateArgs,
  ): Promise<Notification>;
  findUserInAppNotifications(
    userId: string,
    limit?: number,
  ): Promise<Notification[]>;
  countUnreadInAppNotifications(userId: string): Promise<number>;
  markNotificationAsRead(id: string, userId: string): Promise<Notification>;
  markAllNotificationsAsRead(userId: string): Promise<Prisma.BatchPayload>;
  deleteNotificationsBefore(cutoff: Date): Promise<Prisma.BatchPayload>;

  findConfigByCategory(category: string): Promise<SystemConfig[]>;
  upsertConfigValue(
    key: string,
    value: string,
    category: string,
    dataType: string,
    userId: string,
  ): Promise<SystemConfig>;
}
