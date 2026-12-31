import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiResponse } from 'src/common/interfaces/api-response.interface';

type HttpExceptionResponseObject = {
  message?: string | string[];
  error?: string;
  statusCode?: number;
  /** Set by ApiException and by the ValidationPipe. */
  messageCode?: string;
  params?: ApiResponse['params'];
  errors?: ApiResponse['errors'];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isHttpExceptionResponseObject(
  value: unknown,
): value is HttpExceptionResponseObject {
  if (!isObject(value)) return false;

  const msg = value.message;
  const err = value.error;

  const messageOk =
    msg === undefined ||
    typeof msg === 'string' ||
    (Array.isArray(msg) && msg.every((x) => typeof x === 'string'));

  const errorOk = err === undefined || typeof err === 'string';

  return messageOk && errorOk;
}

@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const status = exception.getStatus();
    const exceptionResponse = exception.getResponse();

    let message = 'An error occurred';
    let errorMessage = 'Error';
    let messageCode = `HTTP.${status}`;
    let details: Pick<ApiResponse, 'params' | 'errors'> = {};

    if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
      errorMessage = exceptionResponse;
    } else if (isHttpExceptionResponseObject(exceptionResponse)) {
      const msg = exceptionResponse.message;
      if (typeof msg === 'string') {
        message = msg;
      } else if (Array.isArray(msg) && msg.length > 0) {
        message = msg.join(', ');
      }

      if (typeof exceptionResponse.error === 'string') {
        errorMessage = exceptionResponse.error;
      }
      if (typeof exceptionResponse.messageCode === 'string') {
        messageCode = exceptionResponse.messageCode;
        errorMessage = message;
        const { params, errors } = exceptionResponse;
        details = { ...(params && { params }), ...(errors && { errors }) };
      }
    }

    const errorResponse: ApiResponse = {
      success: false,
      statusCode: status,
      message,
      messageCode,
      errorMessage,
      errorCode: messageCode,
      ...details,
      timestamp: new Date().toISOString(),
    };

    response.status(status).json(errorResponse);
  }
}
