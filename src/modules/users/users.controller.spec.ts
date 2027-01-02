import { staffUser } from 'src/common/testing/auth-user';
import { TokenService } from 'src/modules/auth/services/token.service';
import { Test, TestingModule } from '@nestjs/testing';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('UsersController', () => {
  let controller: UsersController;
  let serviceMock: Record<string, jest.Mock>;
  const receptionist = staffUser('RECEPTIONIST');

  beforeEach(async () => {
    serviceMock = {
      findPublicDoctors: jest.fn(),
      findOne: jest.fn(),
      changePassword: jest.fn(),
      updateProfile: jest.fn(),
      generateTokenPair: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: serviceMock,
        },
        {
          provide: TokenService,
          useValue: serviceMock,
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('getPublicDoctors should delegate to findPublicDoctors with queries', async () => {
    serviceMock.findPublicDoctors.mockResolvedValue([]);
    const result = await controller.getPublicDoctors('s-1', 2, 10);
    expect(result).toEqual([]);
    expect(serviceMock.findPublicDoctors).toHaveBeenCalledWith({
      serviceId: 's-1',
      page: 2,
      limit: 10,
    });
  });

  it('getCurrentUser should delegate to findOne with current user id', async () => {
    serviceMock.findOne.mockResolvedValue({ id: 'u-1' });
    const result = await controller.getCurrentUser('u-1');
    expect(result).toEqual({ id: 'u-1' });
    expect(serviceMock.findOne).toHaveBeenCalledWith('u-1');
  });

  it('updateCurrentUser should delegate to updateProfile', async () => {
    serviceMock.updateProfile.mockResolvedValue({ id: 'u-1' });
    const dto = { fullName: 'Alice' };
    await expect(controller.updateCurrentUser('u-1', dto)).resolves.toEqual({
      id: 'u-1',
    });
    expect(serviceMock.updateProfile).toHaveBeenCalledWith('u-1', dto);
  });

  it('changePassword starts a new session, its refresh token only in the cookie', async () => {
    const dto: ChangePasswordDto = {
      currentPassword: 'old',
      newPassword: 'newPassword123',
    };
    serviceMock.generateTokenPair.mockResolvedValue({
      accessToken: 'access',
      refreshToken: 'refresh',
    });
    const res = { cookie: jest.fn() };
    const result = await controller.changePassword(
      receptionist,
      dto,
      res as never,
    );
    expect(serviceMock.changePassword).toHaveBeenCalledWith(
      receptionist.id,
      dto,
    );
    expect(result).toEqual({ accessToken: 'access' });
    expect(res.cookie).toHaveBeenCalledWith(
      'sclinic_refresh',
      'refresh',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
    );
  });
});
