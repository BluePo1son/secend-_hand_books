import { Injectable } from '@nestjs/common';
import { WechatIdentity, WechatLoginProvider } from './wechat-login.port';

/**
 * Development-only adapter. Real `jscode2session` is deliberately not implemented in M1.
 */
@Injectable()
export class FakeWechatLoginAdapter implements WechatLoginProvider {
  async exchangeCode(code: string): Promise<WechatIdentity> {
    const normalized = code.trim();
    if (!normalized) {
      throw new Error('WeChat login code is required');
    }
    return { openid: `fake:${normalized}` };
  }
}

