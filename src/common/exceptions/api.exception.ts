import { HttpException, HttpStatus } from '@nestjs/common';
import { ApiResponse } from 'src/common/interfaces/api-response.interface';
import type { ErrorParams } from './coded';

export class ApiException extends HttpException {
  constructor(
    errorCode: string,
    errorMessage: string,
    statusCode: HttpStatus = HttpStatus.BAD_REQUEST,
    message: string = 'Operation failed',
    /** Values the interface puts into its translation, such as { minutes: 15 }. */
    params?: ErrorParams,
  ) {
    const response: ApiResponse = {
      success: false,
      statusCode,
      message,
      messageCode: errorCode,
      errorMessage,
      errorCode,
      ...(params && { params }),
      timestamp: new Date().toISOString(),
    };

    super(response, statusCode);
  }
}
