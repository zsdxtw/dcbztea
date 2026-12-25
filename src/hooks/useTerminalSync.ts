import { useEffect } from 'react';
import { startTerminalSync } from '../services/terminalSync';

/** 与其他同源标签页实时同步业务数据；管理后台外壳与自营工作台外壳各挂载一次 */
export function useTerminalSync() {
  useEffect(() => startTerminalSync(), []);
}
