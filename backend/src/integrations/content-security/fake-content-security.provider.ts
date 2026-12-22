import { Injectable } from '@nestjs/common';
import { ContentSecurityCheck, ContentSecurityProvider } from './content-security.port';

/**
 * Development/test-only provider. Real WeChat content security is deferred until AppID integration.
 */
@Injectable()
export class FakeContentSecurityProvider implements ContentSecurityProvider {
  async checkText(_input: ContentSecurityCheck): Promise<void> {
    return Promise.resolve();
  }
}

