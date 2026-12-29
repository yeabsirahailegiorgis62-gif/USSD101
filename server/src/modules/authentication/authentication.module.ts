import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthenticationController } from './authentication.controller';
import { AuthenticationService } from './authentication.service';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret:
          configService.get<string>('app.jwtSecret') ??
          'dev-only-insecure-fallback-change-me',
        signOptions: {
          expiresIn: configService.get<string>('app.jwtExpiresIn') ?? '1h',
        },
      }),
    }),
  ],
  controllers: [AuthenticationController],
  providers: [AuthenticationService, JwtAuthGuard],
  exports: [AuthenticationService, JwtModule, JwtAuthGuard],
})
export class AuthenticationModule {}
