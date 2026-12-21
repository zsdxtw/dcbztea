/**
 * 自有门店 Store
 * - 门店在「销售 > 门店管理」中维护，同时供仓库档案读取/同步
 * - 门店地址默认作为仓库地址（asWarehouse 默认 true），在仓库档案删除对应仓库后置为 false
 */
import { create } from 'zustand';
import type { StoreItem } from '../types';
import { storeItems } from '../data/stores';

interface StoreState {
  stores: StoreItem[];
  addStore: (store: StoreItem) => void;
  updateStore: (id: string, patch: Partial<StoreItem>) => void;
  removeStores: (ids: string[]) => void;
}

export const useStoreStore = create<StoreState>((set) => ({
  stores: storeItems.map((s) => ({ ...s, asWarehouse: s.asWarehouse ?? true, acceptsConsignment: true })),
  addStore: (store) => set((s) => ({ stores: [...s.stores, { ...store, asWarehouse: store.asWarehouse ?? true, acceptsConsignment: true }] })),
  updateStore: (id, patch) => set((s) => ({ stores: s.stores.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
  removeStores: (ids) => set((s) => ({ stores: s.stores.filter((x) => !ids.includes(x.id)) })),
}));
