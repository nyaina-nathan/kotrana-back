import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import type { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const response = host.switchToHttp().getResponse<Response>();

    if (!(exception instanceof HttpException)) {
      this.logger.error(exception);
      response.status(500).json({
        statusCode: 500,
        error: STATUS_CODES[500],
        message: 'Internal server error',
      });
      return;
    }

    const status = exception.getStatus();
    const body = exception.getResponse();
    let error = STATUS_CODES[status] ?? 'Error';
    let message: string | string[] = exception.message;

    if (typeof body === 'string') {
      message = body;
    } else if (body && typeof body === 'object') {
      const record = body as { error?: unknown; message?: unknown };
      if (typeof record.error === 'string') {
        error = record.error;
      }
      if (typeof record.message === 'string' || Array.isArray(record.message)) {
        message = record.message as string | string[];
      }
    }

    response.status(status).json({ statusCode: status, error, message });
  }
}
