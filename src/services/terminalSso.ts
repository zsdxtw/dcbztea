import { useAuthStore } from '../stores/authStore';
import { issueTicket, TICKET_PARAM } from './ssoTicket';

/**
 * 带单点登录票据在新标签页打开站内页面（管理后台 ↔ 自营工作台）。
 * 新标签页启动时核销票据接管登录态，见 ssoTicket.ts。
 * @returns 是否成功打开新标签页；被浏览器拦截时返回 false，调用方可回退为当前标签页跳转
 */
export function openWithSso(path: string): boolean {
  const url = new URL(path, window.location.origin);
  const session = useAuthStore.getState().session;
  if (session) url.searchParams.set(TICKET_PARAM, issueTicket(session));
  const win = window.open(url.pathname + url.search + url.hash, '_blank');
  return !!win;
}

/**
 * 打开管理后台页面（供自营工作台里指向后台的链接使用）：
 * 默认在新标签页打开并带上单点登录票据，不离开工作台；被浏览器拦截时在当前标签页跳转。
 */
export function openAdminPage(path: string, navigate: (to: string) => void) {
  if (!openWithSso(path)) navigate(path);
}
