import { ApiError } from '../services/api';

const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: '无法连接后端服务，请确认 API 已启动或稍后重试',
  INVALID_RESPONSE: '服务返回了无法解析的响应，请稍后重试',
  ADMIN_AUTH_REQUIRED: '请先登录运营后台',
  ADMIN_AUTH_INVALID_SESSION: '管理员登录状态已失效，请重新登录',
  ADMIN_INVALID_CREDENTIALS: '管理员账号或密码错误',
  ADMIN_LOGIN_LOCKED: '登录失败次数过多，账号已临时锁定，请稍后再试',
  ADMIN_CSRF_HEADER_REQUIRED: '后台请求校验头缺失，请刷新页面后重试',
  FORBIDDEN: '当前管理员角色无权执行此操作',
  INVALID_VERIFICATION_STATE: '该认证申请已被处理，请刷新列表查看最新状态',
  VERIFICATION_NOT_FOUND: '认证申请不存在，请刷新列表',
  REJECTION_REASON_REQUIRED: '请填写 1–300 字驳回原因',
  INVITE_EXPIRY_IN_PAST: '过期时间必须晚于当前时间',
  INVITE_CODE_NOT_FOUND: '邀请码不存在，请刷新列表',
  LOCATION_NAME_TAKEN: '预约地点名称已存在，请更换名称',
  LOCATION_NOT_FOUND: '预约地点不存在，请刷新列表',
  INVALID_BOOKING_SETTINGS: '预约设置不合法：须满足时间顺序与至少容纳一个时段',
  VALIDATION_ERROR: '提交内容不符合后端校验要求，请检查后重试',
  RATE_LIMITED: '操作过于频繁，请稍后重试',
};

export function isAdminSessionError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 401 &&
    (error.code === 'ADMIN_AUTH_REQUIRED' || error.code === 'ADMIN_AUTH_INVALID_SESSION')
  );
}

export function isAdminSessionExpiredError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'ADMIN_AUTH_INVALID_SESSION';
}

export function formatAdminError(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (!(error instanceof ApiError)) {
    return fallback;
  }
  const message = MESSAGES[error.code] ?? (error.message || fallback);
  return error.requestId ? `${message}（参考编号：${error.requestId}）` : message;
}
