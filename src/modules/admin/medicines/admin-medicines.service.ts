import { coded } from 'src/common/exceptions/coded';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_MEDICINE_REPOSITORY,
  IMedicineRepository,
} from 'src/core/database/interfaces/medicine.repository.interface';
import { AdminCreateMedicineDto } from './dto/admin-create-medicine.dto';
import { AdminUpdateMedicineDto } from './dto/admin-update-medicine.dto';
import { FilterMedicineDto } from './dto/filter-medicine.dto';
import { buildPagination } from 'src/common/utils/pagination.util';

@Injectable()
export class AdminMedicinesService {
  constructor(
    @Inject(I_MEDICINE_REPOSITORY)
    private readonly medicineRepository: IMedicineRepository,
  ) {}

  /**
   * GET /admin/medicines/statistics
   */
  async getMedicineStatistics() {
    const stats = await this.medicineRepository.getMedicineStatistics();

    return {
      totalMedicines: stats.totalMedicines,
      activeMedicines: stats.activeMedicines,
      inactiveMedicines: stats.totalMedicines - stats.activeMedicines,
      outOfStockMedicines: stats.outOfStockMedicines,
    };
  }

  /**
   * GET /admin/medicines
   * List all medicines with optional search / isActive filter.
   */
  async findAllMedicines(filterDto: FilterMedicineDto) {
    const { isActive, search, page = 1, limit = 10 } = filterDto;

    const [medicines, total] =
      await this.medicineRepository.findMedicinesWithPagination(
        { isActive, search },
        page,
        limit,
      );

    return {
      medicines,
      pagination: buildPagination(total, page, limit),
    };
  }

  /**
   * GET /admin/medicines/:id
   */
  async findOneMedicine(id: string) {
    const medicine = await this.medicineRepository.findMedicineDetail(id);
    if (!medicine) {
      throw new ApiException(
        MessageCodes.MEDICINE_NOT_FOUND,
        'Medicine not found',
        404,
        'Medicine retrieval failed',
      );
    }
    return medicine;
  }

  /**
   * POST /admin/medicines
   */
  async createMedicine(dto: AdminCreateMedicineDto) {
    // Check if code already exists
    const existing = await this.medicineRepository.findMedicineByCode(dto.code);
    if (existing) {
      throw new ApiException(
        MessageCodes.MEDICINE_CODE_EXISTS,
        'Medicine with this code already exists',
        409,
        'Medicine creation failed',
      );
    }

    const medicine = await this.medicineRepository.createMedicinePlain({
      code: dto.code,
      genericName: dto.genericName,
      brandName: dto.brandName,
      concentration: dto.concentration,
      dosageForm: dto.dosageForm,
      defaultUnit: dto.defaultUnit ?? 'viên',
      defaultPrice: dto.defaultPrice,
      isActive: dto.isActive ?? true,
      stockQuantity: dto.stockQuantity ?? 0,
      notes: dto.notes,
      registrationNumber: dto.registrationNumber,
      ingredients: dto.ingredients,
      sideEffects: dto.sideEffects,
      warnings: dto.warnings,
      manufacturerBrand: dto.manufacturerBrand,
      country: dto.country,
      imageUrl: dto.imageUrl,
      usage: dto.usage,
      uses: dto.uses,
    });

    return medicine;
  }

  /**
   * PATCH /admin/medicines/:id
   */
  async updateMedicine(id: string, dto: AdminUpdateMedicineDto) {
    const medicine = await this.medicineRepository.findMedicineDetail(id);
    if (!medicine) {
      throw new ApiException(
        MessageCodes.MEDICINE_NOT_FOUND,
        'Medicine not found',
        404,
        'Medicine update failed',
      );
    }

    if (dto.code) {
      const existing = await this.medicineRepository.findMedicineByCode(
        dto.code,
        id,
      );
      if (existing) {
        throw new ApiException(
          MessageCodes.MEDICINE_CODE_EXISTS,
          'Medicine with this code already exists',
          409,
          'Medicine update failed',
        );
      }
    }

    const updated = await this.medicineRepository.updateMedicineById(id, {
      ...(dto.code !== undefined && { code: dto.code }),
      ...(dto.genericName !== undefined && { genericName: dto.genericName }),
      ...(dto.brandName !== undefined && { brandName: dto.brandName }),
      ...(dto.concentration !== undefined && {
        concentration: dto.concentration,
      }),
      ...(dto.dosageForm !== undefined && { dosageForm: dto.dosageForm }),
      ...(dto.defaultUnit !== undefined && { defaultUnit: dto.defaultUnit }),
      ...(dto.defaultPrice !== undefined && {
        defaultPrice: dto.defaultPrice,
      }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      ...(dto.stockQuantity !== undefined && {
        stockQuantity: dto.stockQuantity,
      }),
      ...(dto.notes !== undefined && { notes: dto.notes }),
      ...(dto.registrationNumber !== undefined && {
        registrationNumber: dto.registrationNumber,
      }),
      ...(dto.ingredients !== undefined && { ingredients: dto.ingredients }),
      ...(dto.sideEffects !== undefined && { sideEffects: dto.sideEffects }),
      ...(dto.warnings !== undefined && { warnings: dto.warnings }),
      ...(dto.manufacturerBrand !== undefined && {
        manufacturerBrand: dto.manufacturerBrand,
      }),
      ...(dto.country !== undefined && { country: dto.country }),
      ...(dto.imageUrl !== undefined && { imageUrl: dto.imageUrl }),
      ...(dto.usage !== undefined && { usage: dto.usage }),
      ...(dto.uses !== undefined && { uses: dto.uses }),
    });

    return updated;
  }

  /**
   * DELETE /admin/medicines/:id
   * Soft-delete setting isActive = false.
   */
  async removeMedicine(id: string) {
    const medicine = await this.medicineRepository.findMedicineDetail(id);
    if (!medicine) {
      throw new ApiException(
        MessageCodes.MEDICINE_NOT_FOUND,
        'Medicine not found',
        404,
        'Medicine deactivation failed',
      );
    }

    const deactivated = await this.medicineRepository.updateMedicineById(id, {
      isActive: false,
    });

    return deactivated;
  }

  /**
   * PATCH /admin/medicines/:id/restore
   */
  async restoreMedicine(id: string) {
    const medicine = await this.medicineRepository.findMedicineDetail(id);
    if (!medicine) {
      throw new ApiException(
        MessageCodes.MEDICINE_NOT_FOUND,
        'Medicine not found',
        404,
        'Medicine activation failed',
      );
    }

    if (medicine.isActive) {
      throw new BadRequestException(
        coded('MEDICINE.ALREADY_ACTIVE', 'Medicine is already active'),
      );
    }

    const restored = await this.medicineRepository.updateMedicineById(id, {
      isActive: true,
    });

    return restored;
  }
}
