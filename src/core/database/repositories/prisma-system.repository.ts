import { Injectable } from '@nestjs/common';
import { Notification, SystemConfig, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ISystemRepository } from '../interfaces/system.repository.interface';

@Injectable()
export class PrismaSystemRepository implements ISystemRepository {
  constructor(private readonly prisma: PrismaService) {}
  createNotification(
    args: Prisma.NotificationCreateArgs,
  ): Promise<Notification> {
    return this.prisma.notification.create(args);
  }

  async findUserInAppNotifications(
    userId: string,
    limit?: number,
  ): Promise<Notification[]> {
    return this.prisma.notification.findMany({
      where: { userId, channel: 'IN_APP' },
      orderBy: { createdAt: 'desc' },
      ...(limit ? { take: limit } : {}),
    });
  }

  async countUnreadInAppNotifications(userId: string): Promise<number> {
    return this.prisma.notification.count({
      where: { userId, channel: 'IN_APP', isRead: false },
    });
  }

  async markNotificationAsRead(
    id: string,
    userId: string,
  ): Promise<Notification> {
    return this.prisma.notification.update({
      where: { id, userId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllNotificationsAsRead(
    userId: string,
  ): Promise<Prisma.BatchPayload> {
    return this.prisma.notification.updateMany({
      where: { userId, channel: 'IN_APP', isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async deleteNotificationsBefore(cutoff: Date): Promise<Prisma.BatchPayload> {
    return this.prisma.notification.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
  }

  async findConfigByCategory(category: string): Promise<SystemConfig[]> {
    return this.prisma.systemConfig.findMany({
      where: { category: category.toUpperCase() },
    });
  }

  async upsertConfigValue(
    key: string,
    value: string,
    category: string,
    dataType: string,
    userId: string,
  ): Promise<SystemConfig> {
    return this.prisma.systemConfig.upsert({
      where: { key },
      update: {
        value,
        updatedBy: userId,
      },
      create: {
        key,
        value,
        category: category.toUpperCase(),
        dataType,
        updatedBy: userId,
      },
    });
  }
}
