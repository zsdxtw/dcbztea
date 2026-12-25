import type { AuthSession } from '../stores/authStore';

/**
 * 终端间单点登录票据（管理后台 ↔ 自营工作台）
 *
 * - 未勾选「记住登录」时，后台登录态只保存在登录时所在标签页的 sessionStorage，新标签页读不到；
 * - 打开另一个终端前先签发一张短期有效的一次性票据，目标标签页启动时凭票据接管登录态；
 * - 票据 60 秒有效、只能核销一次；接管的登录态只写入目标标签页的 sessionStorage，不动原标签页的登录态。
 */

/** 地址栏上携带票据的参数名 */
export const TICKET_PARAM = 'sso';
const TICKET_KEY = 'dacha-terminal-ticket';
const TICKET_TTL_MS = 60 * 1000;
/** 同时挂起的上限：连续点击入口时，先签发的票据仍可核销 */
const MAX_PENDING = 5;

interface PendingTicket {
  ticket: string;
  session: AuthSession;
  exp: number;
}

const readPending = (): PendingTicket[] => {
  try {
    const raw = localStorage.getItem(TICKET_KEY);
    const list = raw ? (JSON.parse(raw) as PendingTicket[]) : [];
    return Array.isArray(list) ? list.filter((p) => p.exp > Date.now()) : [];
  } catch {
    return [];
  }
};

const writePending = (list: PendingTicket[]) => {
  try {
    localStorage.setItem(TICKET_KEY, JSON.stringify(list.slice(-MAX_PENDING)));
  } catch {
    /* 存储不可用：目标标签页需自行登录 */
  }
};

const randomTicket = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
};

/** 签发一张票据并返回；目标地址以 `?${TICKET_PARAM}=${ticket}` 打开 */
export function issueTicket(session: AuthSession): string {
  const ticket = randomTicket();
  const list = readPending();
  list.push({ ticket, session, exp: Date.now() + TICKET_TTL_MS });
  writePending(list);
  return ticket;
}

/**
 * 核销地址栏上的票据并返回其中的登录态（没有票据、已过期或已被核销时返回 null）。
 * 无论是否核销成功，都会把票据参数从地址栏去掉。
 */
export function consumeTicketFromUrl(): AuthSession | null {
  const ticket = new URLSearchParams(window.location.search).get(TICKET_PARAM);
  if (ticket === null) return null;
  const url = new URL(window.location.href);
  url.searchParams.delete(TICKET_PARAM);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  const list = readPending();
  const hit = list.find((p) => p.ticket === ticket);
  writePending(list.filter((p) => p.ticket !== ticket));
  return hit ? hit.session : null;
}
