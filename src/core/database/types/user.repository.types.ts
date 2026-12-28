import { StaffRole } from '@prisma/client';

export interface UserFilterInput {
  role?: StaffRole;
  isActive?: boolean;
  isVerified?: boolean;
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface PatientFilterInput {
  search?: string;
  isGuest?: boolean;
  gender?: string;
  bloodType?: string;
  status?: string;
  page?: number;
  limit?: number;
}
