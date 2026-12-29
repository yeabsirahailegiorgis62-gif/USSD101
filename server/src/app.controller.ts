import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class AppController {
  @Get()
  getHealth(): { status: string; mode: string; service: string } {
    return {
      status: 'ok',
      mode: process.env.APP_MODE ?? 'DEMO',
      service: 'cbe-ussd-simulator-api',
    };
  }
}

