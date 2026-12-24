import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FakeWechatLoginAdapter } from '../integrations/wechat/fake-wechat-login.adapter';
import {
  WECHAT_LOGIN_PROVIDER,
  WechatLoginProvider,
} from '../integrations/wechat/wechat-login.port';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { AvatarImagesService } from './avatar-images.service';
import { StudentRosterService } from './student-roster.service';
import { TokenService } from './token.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthGuard,
    AvatarImagesService,
    TokenService,
    StudentRosterService,
    {
      provide: WECHAT_LOGIN_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): WechatLoginProvider => {
        const driver = config.get<string>('WECHAT_LOGIN_DRIVER');
        if (driver === 'fake') {
          return new FakeWechatLoginAdapter();
        }
        throw new Error(`Unsupported WECHAT_LOGIN_DRIVER: ${String(driver)}`);
      },
    },
  ],
  exports: [AuthService, AuthGuard, TokenService],
})
export class AuthModule {}
