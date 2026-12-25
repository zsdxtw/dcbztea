import { useEffect } from 'react';

/** 已自动增强的列表表格标记（配合 index.css 中的短竖线与边界热区样式） */
const TABLE_ATTR = 'data-col-resizable';
/** 列最小宽度 */
const MIN_COL_WIDTH = 48;
/** 表头列边界左右各 6px 命中可拖拽（与销售订单列表 10px 热区一致） */
const EDGE_HIT = 6;

/**
 * 判断表格是否为「列表表格」：
 * 含 thead、首行全部为单列 th 且至少 2 列；已自带拖拽把手（共享 Table / 销售订单列表）的跳过；
 * 可用 data-no-col-resize 属性手动排除（纯键值信息表项目统一用 InfoGrid，不走 table）。
 */
function isListTable(table: HTMLTableElement): boolean {
  if (table.hasAttribute('data-no-col-resize')) return false;
  if (table.querySelector('.pk-col-resizer')) return false;
  const thead = table.tHead;
  if (!thead || thead.rows.length === 0) return false;
  const row = thead.rows[0];
  if (row.cells.length < 2) return false;
  for (const cell of Array.from(row.cells) as HTMLTableCellElement[]) {
    if (cell.tagName !== 'TH' || cell.colSpan > 1) return false;
  }
  return true;
}

/** 查找鼠标所在的可拖拽表头列（返回该列表头单元格与首行下标） */
function pickResizeCell(target: EventTarget | null, clientX: number): { th: HTMLTableCellElement; index: number } | null {
  const el = target as HTMLElement | null;
  const th = el?.closest?.('th') as HTMLTableCellElement | null;
  if (!th) return null;
  const table = th.closest('table');
  if (!table || table.getAttribute(TABLE_ATTR) !== '1') return null;
  const row = th.parentElement as HTMLTableRowElement | null;
  if (!row || !table.tHead || row.parentElement !== table.tHead || table.tHead.rows[0] !== row) return null;
  const cells = Array.from(row.cells) as HTMLTableCellElement[];
  const index = cells.indexOf(th);
  if (index < 0) return null;
  const rect = th.getBoundingClientRect();
  /* 当前列右边界附近 → 调整当前列 */
  if (index < cells.length - 1 && Math.abs(rect.right - clientX) <= EDGE_HIT) return { th, index };
  /* 当前列左边界附近 → 调整左侧相邻列 */
  if (index > 0 && Math.abs(clientX - rect.left) <= EDGE_HIT) return { th: cells[index - 1], index: index - 1 };
  return null;
}

/**
 * 全局列表表头列宽拖拽：
 * 自动为项目内所有原生列表表格（含弹窗 / 抽屉中的列表、详情内数据表）表头增加短竖线，
 * 并支持拖拽列间短竖线调整左侧列宽，默认列宽按当前宽度固定（与销售订单列表一致）。
 */
export function useGlobalTableColumnResize() {
  useEffect(() => {
    const checked = new WeakSet<HTMLTableElement>();
    let scanRaf = 0;

    /** 标记新出现 / 新渲染的列表表格 */
    const scan = () => {
      scanRaf = 0;
      document.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
        if (checked.has(table)) return;
        checked.add(table);
        if (isListTable(table)) table.setAttribute(TABLE_ATTR, '1');
      });
    };
    const scheduleScan = () => {
      if (scanRaf) return;
      scanRaf = requestAnimationFrame(scan);
    };

    let hoverTh: HTMLTableCellElement | null = null;
    const setHover = (th: HTMLTableCellElement | null) => {
      if (hoverTh === th) return;
      hoverTh?.classList.remove('col-resize-hover');
      hoverTh = th;
      hoverTh?.classList.add('col-resize-hover');
    };

    /** 拖拽中：当前拖动的单元格与起始状态 */
    let drag: {
      th: HTMLTableCellElement;
      index: number;
      startX: number;
      startWidth: number;
      table: HTMLTableElement;
      cells: HTMLTableCellElement[];
      widths: number[];
    } | null = null;

    const onMouseMove = (e: MouseEvent) => {
      if (drag) return;
      /* 兜底：鼠标经过尚未标记的表格时补做标记（覆盖异步渲染 / 重新挂载的表头） */
      const table = (e.target as HTMLElement | null)?.closest?.('table') as HTMLTableElement | null;
      if (table && !checked.has(table)) {
        checked.add(table);
        if (isListTable(table)) table.setAttribute(TABLE_ATTR, '1');
      }
      const hit = pickResizeCell(e.target, e.clientX);
      setHover(hit ? hit.th : null);
    };

    const applyWidths = () => {
      if (!drag) return;
      drag.th.style.width = `${drag.widths[drag.index]}px`;
      const total = drag.widths.reduce((sum, w) => sum + w, 0);
      drag.table.style.width = `${total}px`;
      drag.table.style.minWidth = `${total}px`;
    };

    const onDragMove = (e: MouseEvent) => {
      if (!drag) return;
      const diff = e.clientX - drag.startX;
      drag.widths[drag.index] = Math.max(MIN_COL_WIDTH, drag.startWidth + diff);
      /* 列被缩窄后启用内容换行（配合 index.css 中 table[data-col-resized="1"] 规则） */
      if (drag.widths[drag.index] < drag.startWidth) drag.table.setAttribute('data-col-resized', '1');
      applyWidths();
    };

    const endDrag = () => {
      if (!drag) return;
      drag.th.classList.remove('is-col-dragging');
      drag = null;
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onDragMove);
      window.removeEventListener('mouseup', endDrag);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const hit = pickResizeCell(e.target, e.clientX);
      if (!hit) return;
      const table = hit.th.closest('table') as HTMLTableElement;
      const row = hit.th.parentElement as HTMLTableRowElement;
      const cells = Array.from(row.cells) as HTMLTableCellElement[];
      /* 首次拖拽时按当前渲染宽度固定全部列宽（与销售订单列表一致） */
      const widths = cells.map((cell) => cell.getBoundingClientRect().width);
      cells.forEach((cell, i) => {
        cell.style.boxSizing = 'border-box';
        cell.style.minWidth = '0px';
        cell.style.maxWidth = 'none';
        cell.style.width = `${widths[i]}px`;
      });
      table.style.tableLayout = 'fixed';
      drag = {
        th: hit.th,
        index: hit.index,
        startX: e.clientX,
        startWidth: widths[hit.index],
        table,
        cells,
        widths,
      };
      applyWidths();
      hit.th.classList.add('is-col-dragging');
      setHover(null);
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
      e.preventDefault();
      window.addEventListener('mousemove', onDragMove);
      window.addEventListener('mouseup', endDrag);
    };

    const onLeaveWindow = () => setHover(null);

    scan();
    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.documentElement.addEventListener('mouseleave', onLeaveWindow);

    return () => {
      endDrag();
      observer.disconnect();
      if (scanRaf) cancelAnimationFrame(scanRaf);
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('mousedown', onMouseDown, true);
      document.documentElement.removeEventListener('mouseleave', onLeaveWindow);
      setHover(null);
    };
  }, []);
}
