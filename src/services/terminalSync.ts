import { useOrderFlowStore } from '../stores/orderFlowStore';
import { useInventoryStore } from '../stores/inventoryStore';
import { useReturnStore } from '../stores/returnStore';
import { useSettlementStore } from '../stores/settlementStore';
import { useCustomerStore } from '../stores/customerStore';
import { usePriceStore } from '../stores/priceStore';
import { useSupplierStore } from '../stores/supplierStore';
import { useReportStore } from '../stores/reportStore';
import { useReferralStore } from '../stores/referralStore';
import { useScoreStore } from '../stores/scoreStore';
import { useNoticeStore } from '../stores/noticeStore';
import { useStoreStore } from '../stores/storeStore';

/**
 * 管理后台 ↔ 自营工作台 跨标签页业务数据同步（后端上线前的过渡机制，落地后由接口取代）
 *
 * - 业务数据都在各标签页自己的内存里；本模块让后台标签页与工作台标签页看到同一份数据；
 * - 沿用 purchaseStore 的做法：走 localStorage 的 storage 事件（只有其他标签页会收到）；
 * - 任一标签页的 store 变化后，只把变化的 store 发出去，收到的一方整份替换；
 * - 启动握手：标签页启动或刷新时广播一次上线，在线的其他标签页回传全部数据（刷新工作台不丢后台的最新数据）；
 * - 不做持久化：所有标签页都关闭后重新打开，仍从示例数据起步。
 *
 * purchaseStore 已有自己的跨标签同步（zustand persist），不在此重复接入；界面状态与登录态不同步。
 */

const SYNC_KEY = 'dacha-terminal-sync';
const PING_KEY = 'dacha-terminal-sync-ping';
/** 合并同一 store 的连续写入 */
const DEBOUNCE_MS = 300;
/**
 * 启动握手等待：新上线的标签页先等在线的其他标签页回传数据，这段时间内不发数据，
 * 避免刚启动、还是示例数据的标签页把对方的真实数据覆盖掉。
 */
const HANDSHAKE_WAIT_MS = 1500;

interface SyncMessage {
  /** 发出时间戳 */
  t: number;
  /** 发送方标签页标识：自己发出的事件不再应用 */
  src: string;
  /** 本次发生变化的 store（只含数据字段） */
  states: Record<string, Record<string, unknown>>;
}

/** 参与同步的 store 的最小读写接口（参数按方法写法声明，各业务 store 无需转换即可接入） */
interface SyncedStore {
  getState(): unknown;
  setState(partial: Record<string, unknown>): void;
  subscribe(listener: () => void): () => void;
}

/** 参与同步的 store；名称即消息里的键 */
const SYNCED_STORES: (readonly [string, SyncedStore])[] = [
  ['orderFlow', useOrderFlowStore],
  ['inventory', useInventoryStore],
  ['return', useReturnStore],
  ['settlement', useSettlementStore],
  ['customer', useCustomerStore],
  ['price', usePriceStore],
  ['supplier', useSupplierStore],
  ['report', useReportStore],
  ['referral', useReferralStore],
  ['score', useScoreStore],
  ['notice', useNoticeStore],
  ['store', useStoreStore],
];

const storeOf = (name: string) => SYNCED_STORES.find(([key]) => key === name)?.[1];

/** 只取数据字段；经 JSON 往返一次，保证发出去的内容与对方应用的内容一致 */
const snapshotOf = (store: SyncedStore): Record<string, unknown> =>
  JSON.parse(JSON.stringify(
    Object.fromEntries(Object.entries(store.getState() as Record<string, unknown>).filter(([, value]) => typeof value !== 'function')),
  ));

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 存储不可用或超出配额：跳过本次，下一次变化再同步 */
  }
};

/**
 * 启动同步，返回停止函数。
 * 管理后台外壳与自营工作台外壳各挂载一次，见 useTerminalSync。
 */
export function startTerminalSync(): () => void {
  const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const readyAt = Date.now() + HANDSHAKE_WAIT_MS;
  const dirty = new Set<string>();
  /** 本标签页最近一次发出或应用的各 store 内容：相同内容不再发出，避免两边互相回传 */
  const lastKnown = new Map<string, string>();
  let timer = 0;
  /** 正在应用对方的数据：由此触发的本地变化不算新改动 */
  let applying = false;

  const send = (force: boolean) => {
    timer = 0;
    if (dirty.size === 0) return;
    const states: SyncMessage['states'] = {};
    for (const name of dirty) {
      const store = storeOf(name);
      if (!store) continue;
      const snapshot = snapshotOf(store);
      const json = JSON.stringify(snapshot);
      if (!force && lastKnown.get(name) === json) continue;
      lastKnown.set(name, json);
      states[name] = snapshot;
    }
    dirty.clear();
    if (Object.keys(states).length === 0) return;
    const message: SyncMessage = { t: Date.now(), src: tabId, states };
    write(SYNC_KEY, JSON.stringify(message));
  };

  const apply = (message: SyncMessage) => {
    applying = true;
    try {
      for (const [name, data] of Object.entries(message.states)) {
        const store = storeOf(name);
        if (!store || typeof data !== 'object' || data === null) continue;
        lastKnown.set(name, JSON.stringify(data));
        store.setState(data);
      }
    } finally {
      applying = false;
    }
  };

  const unsubscribes = SYNCED_STORES.map(([name, store]) => store.subscribe(() => {
    if (applying) return;
    dirty.add(name);
    if (!timer) timer = window.setTimeout(() => send(false), Math.max(DEBOUNCE_MS, readyAt - Date.now()));
  }));

  const onStorage = (e: StorageEvent) => {
    if (!e.newValue) return;
    if (e.key === SYNC_KEY) {
      try {
        const message = JSON.parse(e.newValue) as SyncMessage;
        if (message && typeof message.states === 'object' && message.src !== tabId) apply(message);
      } catch {
        /* 内容损坏时忽略 */
      }
      return;
    }
    // 有标签页上线或刷新：回传全部数据（握手）
    if (e.key === PING_KEY) {
      SYNCED_STORES.forEach(([name]) => dirty.add(name));
      send(true);
    }
  };
  window.addEventListener('storage', onStorage);
  // 启动握手：先挂好监听再广播上线，才能收到其他标签页的回传
  write(PING_KEY, String(Date.now()));

  return () => {
    unsubscribes.forEach((unsubscribe) => unsubscribe());
    window.removeEventListener('storage', onStorage);
    if (timer) window.clearTimeout(timer);
  };
}
