import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from 'src/common/types/express';
import { AuditService } from 'src/modules/access/audit.service';
import {
  ISystemRepository,
  I_SYSTEM_REPOSITORY,
} from 'src/core/database/interfaces/system.repository.interface';
import { Inject } from '@nestjs/common';
import { getBrandName } from 'src/config/brand.config';
import type { UpdateClinicProfileDto } from './dto/clinic-profile.dto';
import { FLOW_CATEGORY, FlowConfig } from 'src/core/visits/flow-config';
import { VisitDesk } from 'src/core/visits/visit-desk';
import { VisitStore } from 'src/core/visits/visit-store';

export type PublicClinic = { name: string } & Partial<
  Pick<
    UpdateClinicProfileDto,
    | 'address'
    | 'phone'
    | 'email'
    | 'licenseNumber'
    | 'openDays'
    | 'openTime'
    | 'closeTime'
  >
>;

@Injectable()
export class AdminSettingsService {
  constructor(
    @Inject(I_SYSTEM_REPOSITORY)
    private readonly systemRepository: ISystemRepository,
    private readonly visitStore: VisitStore,
    private readonly visitDesk: VisitDesk,
    private readonly audit: AuditService,
  ) {}

  /**
   * Get settings by category (namespace)
   */
  async getSettingsByCategory(
    category: string,
  ): Promise<Record<string, unknown>> {
    const configs = await this.systemRepository.findConfigByCategory(category);

    const settings: Record<string, unknown> = {};
    configs.forEach((c) => {
      // Convert value based on dataType
      let val: unknown = c.value;
      if (c.dataType === 'number') val = Number(c.value);
      if (c.dataType === 'boolean') val = c.value === 'true';
      if (c.dataType === 'json') {
        try {
          val = JSON.parse(c.value) as unknown;
        } catch {
          val = {};
        }
      }

      // Map key "clinic.name" to "name" if we want to strip the prefix
      const key = c.key.includes('.') ? c.key.split('.').pop()! : c.key;
      settings[key] = val;
    });

    return settings;
  }

  /**
   * Batch update settings for a specific category
   */
  async updateSettings(
    category: string,
    data: Record<string, unknown>,
    user: AuthUser,
  ) {
    const operations: Promise<unknown>[] = [];

    for (const [shortKey, value] of Object.entries(data)) {
      if (value === undefined) continue;

      const fullKey = `${category.toLowerCase()}.${shortKey}`;
      const stringValue =
        typeof value === 'object'
          ? JSON.stringify(value)
          : String(value as string | number | boolean);
      const dataType = typeof value;

      operations.push(
        this.systemRepository.upsertConfigValue(
          fullKey,
          stringValue,
          category,
          dataType === 'object' ? 'json' : dataType,
          user.id,
        ),
      );
    }

    if (operations.length > 0) {
      await Promise.all(operations);
      await this.audit.record(user, {
        action: 'SETTINGS_CHANGE',
        entityType: 'SystemConfig',
        entityId: category,
        detail: JSON.parse(JSON.stringify(data)) as Prisma.InputJsonObject,
      });
    }

    return data;
  }

  /** How the clinic works. Values nobody has set are the defaults. */
  getFlowSettings(): Promise<FlowConfig> {
    return this.visitStore.config();
  }

  async updateFlowSettings(data: Partial<FlowConfig>, user: AuthUser) {
    await this.updateSettings(FLOW_CATEGORY, data, user);
    await this.visitDesk.settingsChanged(user.id);
    return this.getFlowSettings();
  }

  /** Only the details that appear on printed documents. */
  async getPrintedClinicProfile() {
    const { name, address, phone, taxId, licenseNumber } =
      (await this.getSettingsByCategory(
        'CLINIC',
      )) as Partial<UpdateClinicProfileDto>;
    return { name, address, phone, taxId, licenseNumber };
  }

  /** What anybody may know, for the public pages and the assistant. */
  async getPublicClinic(): Promise<PublicClinic> {
    const profile = (await this.getSettingsByCategory(
      'CLINIC',
    )) as Partial<UpdateClinicProfileDto>;
    const { address, phone, email, licenseNumber } = profile;
    const { openDays, openTime, closeTime } = profile;
    return {
      name: profile.name ?? getBrandName(),
      address,
      phone,
      email,
      licenseNumber,
      // Half of it would mislead: the days and both times, or nothing
      ...(openDays?.length &&
        openTime &&
        closeTime && { openDays, openTime, closeTime }),
    };
  }

  /**
   * Get all settings grouped by category
   */
  async getAllSettings() {
    const categories = ['CLINIC', 'BOOKING', 'NOTIFICATION', 'SECURITY'];
    const results: Record<string, unknown> = {};

    for (const cat of categories) {
      results[cat.toLowerCase()] = await this.getSettingsByCategory(cat);
    }

    results.flow = await this.getFlowSettings();

    return results;
  }
}
