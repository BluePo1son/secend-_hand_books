import { ApiError } from '../services/api-client';

const ERROR_MESSAGES: Record<string, string> = {
  NETWORK_ERROR: '无法连接后端服务，请检查网络或稍后重试',
  AUTH_REQUIRED: '请先登录',
  AUTH_INVALID_SESSION: '登录状态已失效，请重新登录',
  VERIFICATION_REQUIRED: '请先完成校内认证',
  ACCOUNT_BANNED: '账号已被封禁，仅可只读查看',
  FORBIDDEN: '当前账号无权执行此操作',
  INVITE_CODE_INVALID: '邀请码无效，请核对后重试',
  INVITE_CODE_EXPIRED: '邀请码已过期，请联系运营获取新邀请码',
  INVITE_CODE_EXHAUSTED: '邀请码使用次数已用尽，请联系运营',
  ALREADY_VERIFIED: '已完成校内认证，无需重复提交',
  VERIFICATION_ALREADY_PENDING: '已有认证申请正在审核，请耐心等待',
  VERIFICATION_STATEMENT_REQUIRED: '请填写 5–500 字认证说明',
  VERIFICATION_METHOD_NOT_AVAILABLE: '当前认证方式暂不可用，请按页面提示完成认证',
  VALIDATION_ERROR: '提交内容不符合要求，请检查后重试',
  INVALID_CURSOR: '列表分页信息已失效，请重新加载',
  INVALID_SEARCH_QUERY: '请输入有效的书名关键词',
  SEARCH_QUERY_TOO_LONG: '书名关键词最多 30 个字符',
  MESSAGE_LENGTH_INVALID: '消息需为 1–500 个字符',
  CANNOT_CONTACT_OWN_LISTING: '不能咨询自己发布的书目',
  LISTING_NOT_AVAILABLE: '书目已不在售，无法发起留言',
  CONVERSATION_NOT_FOUND: '会话不存在或不可访问',
  CONVERSATION_READ_ONLY: '该书已不在售，无法继续发送消息',
  INVALID_READ_CURSOR: '已读位置同步失败，历史消息仍可查看',
  CONTENT_SECURITY_UNAVAILABLE: '内容安全服务暂时不可用，请稍后重试',
  PRICE_EXCEEDS_ORIGINAL: '二手价不能高于原价',
  IDEMPOTENCY_KEY_REQUIRED: '发布请求缺少校验标识，请重新提交',
  INVALID_IDEMPOTENCY_KEY: '发布请求校验标识无效，请重新提交',
  IDEMPOTENCY_KEY_CONFLICT: '上次发布结果尚未确认，请先到「我的发布」核对后再试',
  LISTING_NOT_FOUND: '书目不存在或不可查看',
  LISTING_NOT_EDITABLE: '当前状态的书目不可编辑',
  INVALID_STATE_TRANSITION: '书目状态已更新，请刷新后重试',
  RATE_LIMITED: '操作过于频繁，请稍后重试',
  SERVICE_UNAVAILABLE: '服务暂时不可用，请稍后重试',
  INTERNAL_ERROR: '服务暂时不可用，请稍后重试',
};

export function formatApiError(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (!(error instanceof ApiError)) {
    return fallback;
  }
  const base = ERROR_MESSAGES[error.code] ?? (error.message || fallback);
  return error.requestId ? `${base}（参考编号：${error.requestId}）` : base;
}

/**
 * Network failures and server-side 5xx responses leave the publish outcome unknown.
 * Definite HTTP rejections (4xx) are safe to settle and discard the idempotency key.
 */
export function isUncertainError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}
