import type { Locale } from '../locale';
import { en } from './en';
import { vi } from './vi';

export type Messages = typeof vi;
export type NotificationCode = keyof Messages['notifications'];

export const MESSAGES: Record<Locale, Messages> = { vi, en };
