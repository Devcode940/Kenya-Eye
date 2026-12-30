import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import { memoryStorage } from "multer";
import type { Observable } from "rxjs";
import { mediaLimits } from "../voice-media";
import type { SupporterRequest } from "./supporter-auth.guard";

/**
 * Select Multer's hard limits after guards have resolved entitlement. Free
 * uploads therefore keep the original 3 × 8 MiB/16 MiB caps, while verified
 * active supporters get 6 × 20 MiB/60 MiB caps. Controller checks repeat the
 * aggregate cap before any file is stored.
 */
@Injectable()
export class SupporterMediaInterceptor implements NestInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<SupporterRequest>();
    const limits = mediaLimits(req.supporter?.active === true);
    const Interceptor = FilesInterceptor("media", limits.files, {
      storage: memoryStorage(),
      limits: {
        fileSize: limits.fileBytes,
        files: limits.files,
        fields: 12,
        parts: 16,
      },
    });
    const interceptor = new Interceptor() as NestInterceptor;
    return interceptor.intercept(context, next);
  }
}
