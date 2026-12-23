import { useEffect } from 'react';
import { useAuthStore } from '../stores/authStore';
import { onRemoteSignOut } from '../services/authSync';

/** 单点退出：其他标签页退出登录（含会话超时）后，本标签页同步退出；管理后台与自营工作台外壳都要挂载 */
export function useCrossTabLogout() {
  useEffect(
    () =>
      onRemoteSignOut((reason) => {
        const store = useAuthStore.getState();
        if (store.session) store.signOut(reason === 'timeout' ? 'timeout' : undefined);
      }),
    [],
  );
}
