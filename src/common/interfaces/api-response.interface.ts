export interface ApiResponse<T = any> {
  success: boolean;
  statusCode: number;
  message: string;
  messageCode: string;
  data?: T;
  errorMessage?: string;
  errorCode?: string;
  timestamp: string;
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
