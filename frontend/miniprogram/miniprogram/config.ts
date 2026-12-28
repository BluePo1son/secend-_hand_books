/**
 * 后端源站地址（不含结尾斜杠）。
 * - 测试环境（IP + 端口）：改为 http://<服务器IP>:6163，例如 http://192.168.1.20:6163
 * - 本机联调：改为 http://127.0.0.1:3000
 */
const SERVER_BASE_URL = 'http://39.97.33.4:6163';

export const API_BASE_URL = `${SERVER_BASE_URL}/api/v1`;

/** 后端静态资源（卖家实拍图 / 头像 /uploads/...）所在的源站地址。 */
export const ASSET_BASE_URL = SERVER_BASE_URL;
