import { ApiError } from '../services/api';

const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: '无法连接后端服务，请确认 API 已启动或稍后重试',
  INVALID_RESPONSE: '服务返回了无法解析的响应，请稍后重试',
  ADMIN_AUTH_REQUIRED: '请先登录运营后台',
  ADMIN_AUTH_INVALID_SESSION: '管理员登录状态已失效，请重新登录',
  ADMIN_INVALID_CREDENTIALS: '管理员账号或密码错误',
  ADMIN_LOGIN_LOCKED: '登录失败次数过多，账号已临时锁定，请稍后再试',
  ADMIN_CSRF_HEADER_REQUIRED: '后台请求校验头缺失，请刷新页面后重试',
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
  REPORT_NOT_FOUND: '举报不存在，请刷新队列',
  INVALID_STATE_TRANSITION: '记录状态已变化，请刷新查看最新状态',
  FORBIDDEN: '当前管理员角色无权执行此操作',
  LISTING_NOT_FOUND: '目标书目不存在',
  LISTING_ALREADY_REMOVED: '书目已永久移除，不能重复处置',
  LISTING_ALREADY_FORCE_DELISTED: '书目已强制下架，不能重复处置',
  LISTING_NOT_ELIGIBLE_FOR_FORCE_DELIST: '已售出书目不可强制下架，可按规则永久移除',
  ENFORCEMENT_FIELDS_INVALID: '处置字段不合法：具体原因 1–1000 字、规则依据 1–500 字必填',
  EVIDENCE_REFS_INVALID: '证据文本引用最多 10 条、每条 1–500 字',
  IDEMPOTENCY_KEY_REQUIRED: '处置请求缺少幂等标识，请重试',
  INVALID_IDEMPOTENCY_KEY: '处置请求幂等标识无效，请重试',
  IDEMPOTENCY_KEY_CONFLICT: '重复请求内容不一致，请刷新后重试',
  APPEAL_NOT_FOUND: '申诉不存在，请刷新列表',
  SELLER_BANNED: '卖家账号仍被封禁，不能恢复在售，可恢复为强制下架（需整改）',
  RESTORATION_CONTENT_NOT_COMPLIANT: '内容重新校验未通过，不能恢复在售，可恢复为强制下架',
  CONTENT_SECURITY_UNAVAILABLE: '内容安全服务暂时不可用，请稍后重试',
  LISTING_HAS_OTHER_ACTIVE_ENFORCEMENT: '书目仍有其他生效处置，不能通过旧处置单恢复',
  USER_NOT_FOUND: '用户不存在，请核对来源用户 UUID',
  RESERVATION_NOT_FOUND: '预约不存在，请核对预约 ID',
  OVERVIEW_RANGE_TOO_LARGE: '总览统计区间最多 90 天，请缩小日期范围',
  EXPORT_RANGE_REQUIRED: '导出必须同时指定起始与截止日期',
  EXPORT_RANGE_TOO_LARGE: '导出区间最多 31 个自然日，请缩小日期范围',
  EXPORT_ROW_LIMIT_EXCEEDED: '导出命中行数超过 5000 行上限，请缩小筛选范围后重试',
  INVALID_CURSOR: '分页游标无效，请重新加载第一页',
  ACCOUNT_BANNED: '账号已被封禁',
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
