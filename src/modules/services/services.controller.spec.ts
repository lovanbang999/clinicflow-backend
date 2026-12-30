import { Test, TestingModule } from '@nestjs/testing';
import { ServicesController } from './services.controller';
import { ServicesService } from './services.service';
import { NotFoundException } from '@nestjs/common';

describe('ServicesController', () => {
  let controller: ServicesController;
  let serviceMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    serviceMock = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      getStatistics: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      restore: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ServicesController],
      providers: [{ provide: ServicesService, useValue: serviceMock }],
    }).compile();

    controller = module.get<ServicesController>(ServicesController);
  });

  describe('findAll', () => {
    it('should build filter object correctly and call service.findAll', async () => {
      const expectedResult = [{ id: 'srv-123', name: 'General Consultation' }];
      serviceMock.findAll.mockResolvedValue(expectedResult);

      const result = await controller.findAll(
        'true',
        'Consultation',
        'EXAMINATION',
        'DOCTOR',
      );

      expect(serviceMock.findAll).toHaveBeenCalledWith({
        isActive: true,
        search: 'Consultation',
        categoryType: 'EXAMINATION',
        performedBy: 'DOCTOR',
      });
      expect(result).toBe(expectedResult);
    });

    it('should handle undefined parameters and build clean filter object', async () => {
      const expectedResult = [{ id: 'srv-123', name: 'General Consultation' }];
      serviceMock.findAll.mockResolvedValue(expectedResult);

      const result = await controller.findAll(
        undefined,
        undefined,
        undefined,
        'INVALID_PERFORMED_BY',
      );

      expect(serviceMock.findAll).toHaveBeenCalledWith({});
      expect(result).toBe(expectedResult);
    });

    it('should build isActive as false when string is not true', async () => {
      serviceMock.findAll.mockResolvedValue([]);
      await controller.findAll('false');
      expect(serviceMock.findAll).toHaveBeenCalledWith({ isActive: false });
    });
  });

  describe('findOne', () => {
    it('should call findOne with id and return service details', async () => {
      const serviceId = 'srv-uuid';
      const serviceDetail = { id: serviceId, name: 'General Consultation' };
      serviceMock.findOne.mockResolvedValue(serviceDetail);

      const result = await controller.findOne(serviceId);

      expect(serviceMock.findOne).toHaveBeenCalledWith(serviceId);
      expect(result).toBe(serviceDetail);
    });

    it('should propagate NotFoundException from service', async () => {
      const serviceId = 'invalid-uuid';
      serviceMock.findOne.mockRejectedValue(new NotFoundException());

      await expect(controller.findOne(serviceId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
