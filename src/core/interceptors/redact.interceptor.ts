import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { redact } from 'src/common/permissions/data-classes';
import { RequestWithUser } from 'src/common/types/express';

/** Takes out of every response what the caller's roles may not see. */
@Injectable()
export class RedactInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { user } = context.switchToHttp().getRequest<RequestWithUser>();
    return next
      .handle()
      .pipe(
        map((data: unknown) =>
          data instanceof StreamableFile
            ? data
            : redact(data, user?.permissions ?? []),
        ),
      );
  }
}
