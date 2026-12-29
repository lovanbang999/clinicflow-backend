export interface ApiResponse<T = any> {
  success: boolean;
  statusCode: number;
  message: string;
  messageCode: string;
  data?: T;
  errorMessage?: string;
  errorCode?: string;
  /** Values for the translation of messageCode. */
  params?: Record<string, string | number>;
  /** What is wrong with each field of the request. */
  errors?: FieldError[];
  timestamp: string;
}

export interface FieldError {
  /** Path of the field, such as `items.0.quantity`. */
  field: string;
  /** Name of the broken rule, such as `VALIDATION.MIN_LENGTH`. */
  code: string;
  params?: Record<string, string | number>;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}
