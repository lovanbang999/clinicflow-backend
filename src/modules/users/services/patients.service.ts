import { toLocale } from 'src/common/i18n/locale';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AccountType } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { generateTemporaryPassword } from 'src/common/utils/password.util';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_ANALYTICS_REPOSITORY,
  IBookingAnalyticsRepository,
} from 'src/core/database/interfaces/booking-analytics.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
} from 'src/core/database/interfaces/user.repository.interface';
import { PatientCodeService } from 'src/core/database/patient-code.service';
import { MailService } from 'src/modules/notifications/mail.service';
import { FilterPatientDto } from '../dto/filter-patient.dto';
import {
  CreateGuestPatientDto,
  RegisterPatientDto,
} from '../dto/quick-create-patient.dto';
import { UpdatePatientProfileDto } from '../dto/update-patient-profile.dto';
import { startOfClinicDay } from 'src/common/utils/date.util';

@Injectable()
export class PatientsService {
  private readonly logger = new Logger(PatientsService.name);

  constructor(
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    @Inject(I_BOOKING_ANALYTICS_REPOSITORY)
    private readonly bookingAnalyticsRepository: IBookingAnalyticsRepository,
    private readonly patientCodeService: PatientCodeService,
    private readonly mailService: MailService,
  ) {}

  /**
   * Create or find a patient with a system account
   */
  async registerPatient(dto: RegisterPatientDto) {
    const {
      fullName,
      phone,
      email,
      dateOfBirth,
      gender,
      address,
      nationalId,
      bloodType,
    } = dto;

    // 1. Check if User with this phone or email exists
    const existingUser = await this.userRepository.findByPhoneOrEmail(
      phone,
      email,
    );

    if (existingUser) {
      return existingUser;
    }

    // 2. Check if Guest PatientProfile with this phone exists
    const existingGuest =
      await this.profileRepository.findGuestPatientByPhone(phone);

    if (existingGuest) {
      // Upgrade Guest to User
      const tempPassword = generateTemporaryPassword();
      const hashedPassword = await bcrypt.hash(tempPassword, 10);

      const userData = {
        email,
        password: hashedPassword,
        fullName,
        phone,
        accountType: AccountType.PATIENT,
        isActive: true,
        isVerified: true,
        isPasswordTemp: true,
        locale: existingGuest.locale,
        ...(dateOfBirth && { dateOfBirth: new Date(dateOfBirth) }),
        ...(gender && { gender }),
        ...(address && { address }),
      };

      const profileData = {
        fullName,
        ...(dateOfBirth && { dateOfBirth: new Date(dateOfBirth) }),
        ...(gender && { gender }),
        ...(address && { address }),
        ...(nationalId && { nationalId }),
        ...(bloodType && { bloodType }),
      };

      const upgradedUserWithProfile =
        await this.userRepository.createGuestAsUserTransaction(
          existingGuest.id,
          userData,
          profileData,
        );

      this.logger.log(
        `Successfully upgraded guest patient profile ${existingGuest.id} to user account ${upgradedUserWithProfile.id}`,
      );

      // Send welcome email with temporary password asynchronously
      void this.mailService
        .sendTemporaryPasswordEmail(
          email,
          fullName,
          tempPassword,
          toLocale(upgradedUserWithProfile.locale),
        )
        .catch((err: unknown) => {
          const errMsg = err instanceof Error ? err.message : String(err);
          this.logger.error(
            `Failed to send temp password email to upgraded guest: ${errMsg}`,
          );
        });

      return {
        ...upgradedUserWithProfile,
        tempPassword,
      };
    }

    // 3. Create fresh User and PatientProfile
    const tempPassword = generateTemporaryPassword();
    const hashedPassword = await bcrypt.hash(tempPassword, 10);
    const patientCode = await this.patientCodeService.generate();

    const userData = {
      email,
      password: hashedPassword,
      fullName,
      phone,
      accountType: AccountType.PATIENT,
      isActive: true,
      isVerified: true,
      isPasswordTemp: true,
      ...(dateOfBirth && { dateOfBirth: new Date(dateOfBirth) }),
      ...(gender && { gender }),
      ...(address && { address }),
    };

    const profileData = {
      patientCode,
      fullName,
      phone,
      email,
      ...(dateOfBirth && { dateOfBirth: new Date(dateOfBirth) }),
      ...(gender && { gender }),
      ...(address && { address }),
      ...(nationalId && { nationalId }),
      ...(bloodType && { bloodType }),
      isGuest: false,
    };

    const result = await this.userRepository.createRegisteredPatient(
      userData,
      profileData,
    );

    this.logger.log(
      `Successfully registered new patient ${result.id} with patient code ${patientCode}`,
    );

    // Send welcome email with temporary password asynchronously
    void this.mailService
      .sendTemporaryPasswordEmail(
        email,
        fullName,
        tempPassword,
        toLocale(result.locale),
      )
      .catch((err: unknown) => {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `Failed to send temp password email to new patient: ${errMsg}`,
        );
      });

    return {
      ...result,
      tempPassword,
    };
  }

  /**
   * Create or find a guest patient (profile only)
   */
  async createGuestPatient(dto: CreateGuestPatientDto) {
    const {
      fullName,
      phone,
      dateOfBirth,
      gender,
      address,
      nationalId,
      bloodType,
    } = dto;

    // 1. Check if User with this phone exists (registered patients)
    const existingUser = await this.userRepository.findByPhone(phone);

    if (existingUser) {
      return {
        id: existingUser.id,
        fullName: existingUser.fullName,
        phone: existingUser.phone,
        dateOfBirth: existingUser.dateOfBirth,
        gender: existingUser.gender,
        address: existingUser.address,
        accountType: AccountType.PATIENT,
        patientProfile: existingUser.patientProfile,
      };
    }

    // 2. Check if Guest PatientProfile with this phone exists
    const existingGuest =
      await this.profileRepository.findGuestPatientByPhone(phone);

    if (existingGuest) {
      return {
        id: existingGuest.id,
        fullName: existingGuest.fullName,
        phone: existingGuest.phone,
        dateOfBirth: existingGuest.dateOfBirth,
        gender: existingGuest.gender,
        address: existingGuest.address,
        accountType: AccountType.PATIENT,
        patientProfile: {
          id: existingGuest.id,
          patientCode: existingGuest.patientCode,
        },
      };
    }

    // 3. Create new Guest Profile
    const patientCode = await this.patientCodeService.generate();
    const guestData = {
      patientCode,
      fullName,
      phone,
      dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      gender,
      address,
      nationalId,
      bloodType,
      isGuest: true,
    };

    const guestProfile = await this.profileRepository.createGuestPatientProfile(
      { data: guestData },
    );

    this.logger.log(
      `Successfully created guest patient profile ${guestProfile.id} with patient code ${patientCode}`,
    );

    return {
      id: guestProfile.id,
      fullName: guestProfile.fullName,
      phone: guestProfile.phone,
      dateOfBirth: guestProfile.dateOfBirth,
      gender: guestProfile.gender,
      address: guestProfile.address,
      accountType: AccountType.PATIENT,
      patientProfile: {
        id: guestProfile.id,
        patientCode: guestProfile.patientCode,
      },
    };
  }

  /**
   * Find all patient profiles with filters and pagination (ADMIN/RECEPTIONIST only)
   * Includes both guests and registered patients
   */
  async findAllPatients(filterDto: FilterPatientDto) {
    const pPage = parseInt(String(filterDto.page), 10) || 1;
    const pLimit = parseInt(String(filterDto.limit), 10) || 10;

    const [profiles, total] =
      await this.profileRepository.findPatientProfilesWithPagination(filterDto);

    // Map profiles to a format the frontend expects (User-like objects)
    const users = profiles.map((profile) => {
      if (profile.user) {
        return {
          ...profile.user,
          dateOfBirth: profile.dateOfBirth,
          gender: profile.gender,
          patientProfile: {
            id: profile.id,
            patientCode: profile.patientCode,
          },
        };
      }
      // Guest profile mapping to User-like object
      return {
        id: profile.id, // Use profile ID as ID for guest
        fullName: profile.fullName,
        phone: profile.phone,
        email: profile.email,
        accountType: AccountType.PATIENT,
        isActive: true,
        dateOfBirth: profile.dateOfBirth,
        gender: profile.gender,
        patientProfile: {
          id: profile.id,
          patientCode: profile.patientCode,
        },
      };
    });

    return {
      items: users,
      total,
      page: pPage,
      limit: pLimit,
    };
  }

  /**
   * Get patient statistics for receptionist dashboard
   */
  async getPatientsStats() {
    const startOfToday = startOfClinicDay();

    const [totalPatients, newToday, activeAppointments] = await Promise.all([
      this.profileRepository.countTotalPatients(),
      this.profileRepository.countPatientsCreatedAfter(startOfToday),
      this.bookingAnalyticsRepository.countActiveAppointmentsGroup(
        startOfToday,
      ),
    ]);

    return {
      totalPatients,
      newToday,
      activeAppointments,
    };
  }

  /**
   * Update patient profile (RECEPTIONIST/ADMIN)
   */
  async updatePatientProfile(id: string, dto: UpdatePatientProfileDto) {
    const {
      email,
      fullName,
      phone,
      gender,
      dateOfBirth,
      address,
      bloodType,
      ...profileData
    } = dto;

    const profileUpdateData = {
      fullName:
        fullName !== undefined ? fullName?.trim() || undefined : undefined,
      phone: phone !== undefined ? phone?.trim() || null : undefined,
      email: email !== undefined ? email?.trim() || null : undefined,
      gender,
      dateOfBirth:
        dateOfBirth !== undefined
          ? dateOfBirth?.trim()
            ? new Date(dateOfBirth)
            : null
          : undefined,
      address: address !== undefined ? address?.trim() || null : undefined,
      bloodType:
        bloodType !== undefined ? bloodType?.trim() || null : undefined,
      nationalId: profileData.nationalId?.trim() || undefined,
      insuranceNumber: profileData.insuranceNumber?.trim() || undefined,
      insuranceProvider: profileData.insuranceProvider?.trim() || undefined,
      insuranceExpiry: profileData.insuranceExpiry?.trim()
        ? new Date(profileData.insuranceExpiry)
        : undefined,
      allergies: profileData.allergies?.trim() || undefined,
      chronicConditions: profileData.chronicConditions?.trim() || undefined,
      familyHistory: profileData.familyHistory?.trim() || undefined,
    };

    const userUpdateData = {
      email,
      fullName,
      phone,
      gender,
      dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : undefined,
      address,
    };

    const result = await this.profileRepository.updatePatientProfileTransaction(
      id,
      profileUpdateData,
      userUpdateData,
    );

    if (!result) {
      throw new ApiException(
        MessageCodes.PATIENT_NOT_FOUND,
        'Patient profile not found',
        404,
      );
    }

    this.logger.log(
      `Successfully updated patient profile ${id} and its associated user account (if any)`,
    );

    return result;
  }
}
