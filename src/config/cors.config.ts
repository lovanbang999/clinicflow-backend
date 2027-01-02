import { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { getFrontendOrigins } from './frontend.config';

export function getHttpCorsOptions(): CorsOptions {
  return {
    origin: getFrontendOrigins(),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Display-Key'],
  };
}

export function getWebSocketCorsOptions() {
  return {
    origin: (
      requestOrigin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Allow non-browser / same-origin requests with no Origin header
      if (!requestOrigin) {
        callback(null, true);
        return;
      }

      const allowedOrigins = getFrontendOrigins();
      if (allowedOrigins.includes(requestOrigin)) {
        callback(null, true);
        return;
      }

      callback(new Error(`Origin ${requestOrigin} not allowed by CORS`), false);
    },
    credentials: true,
  };
}
