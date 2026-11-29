import { Controller, Get, Header, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { LiveStatus } from '@ridephoto/shared-types';
import { DependenciesService } from './dependencies.service';

const statusSchema = (status: string) => ({
  type: 'object' as const,
  required: ['status'],
  properties: { status: { type: 'string' as const, enum: [status] } },
});

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@Inject(DependenciesService) private readonly dependencies: DependenciesService) {}

  @Get('live')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ description: 'HTTP process is running', schema: statusSchema('ok') })
  live(): LiveStatus {
    return { status: 'ok' };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ description: 'PostgreSQL, pgvector and Redis are available', schema: statusSchema('ok') })
  @ApiServiceUnavailableResponse({ description: 'A dependency is unavailable', schema: statusSchema('unavailable') })
  async ready(): Promise<LiveStatus> {
    try {
      await Promise.all([this.dependencies.checkDatabase(), this.dependencies.checkRedis()]);
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException({ status: 'unavailable' });
    }
  }
}
