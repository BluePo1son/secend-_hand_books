export const WECHAT_LOGIN_PROVIDER = Symbol('WECHAT_LOGIN_PROVIDER');

export interface WechatIdentity {
  openid: string;
}

export interface WechatLoginProvider {
  exchangeCode(code: string): Promise<WechatIdentity>;
}

