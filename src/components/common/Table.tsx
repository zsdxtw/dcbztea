import { useState, useCallback, useRef, useEffect, Fragment, type ReactNode } from 'react';
import HScrollBox from './HScrollBox';

interface TableProps {
  headers: ReactNode[];
  rows: ReactNode[][];
  /** 指定列的内容区最小宽度（按表头文本匹配，不含单元格内边距）：自动测量不足该值时按该值，其余列仍按内容自适应 */
  colMinWidths?: Record<string, number>;
  /** 默认列宽（与 headers 一一对应，单位 px）：传入时作为打开时的初始列宽，不再自动测量 */
  defaultColWidths?: number[];
  /** 行展开内容（与 rows 一一对应；为 null 时该行不展开）：渲染在该行下方、横跨全部列 */
  expandedRows?: (ReactNode | null)[];
  /** 分组标题行：键为行下标，值渲染在该行之前并横跨全部列（按履约单分组视图用） */
  groupHeaders?: Record<number, ReactNode>;
}

const MIN_COL_WIDTH = 48;

/** 可调整列宽的表格组件（表头列间短竖线，拖拽调整左侧列宽，默认列宽固定） */
export default function Table({ headers, rows, colMinWidths, defaultColWidths, expandedRows, groupHeaders }: TableProps) {
  const [colWidths, setColWidths] = useState<number[]>(() =>
    defaultColWidths && defaultColWidths.length === headers.length ? defaultColWidths : []);
  const [resizingIdx, setResizingIdx] = useState<number | null>(null);
  /** 列被拖拽缩窄后启用换行（配合 index.css 中 table[data-col-resized="1"] 规则） */
  const [colResized, setColResized] = useState(false);
  const tableRef = useRef<HTMLTableElement>(null);
  const dragging = useRef<{ colIndex: number; startX: number; startWidth: number } | null>(null);

  // 初始化列宽：按当前渲染宽度固定（隐藏容器内暂不可测时，显示后由 ResizeObserver 补测）
  useEffect(() => {
    const table = tableRef.current;
    if (!table || colWidths.length > 0) return;
    const measure = () => {
      const ths = table.querySelectorAll('thead th');
      if (ths.length === 0) return;
      const widths = Array.from(ths).map((th, i) => {
        const min = typeof headers[i] === 'string' ? colMinWidths?.[headers[i] as string] : undefined;
        if (!min) return th.getBoundingClientRect().width;
        const cs = getComputedStyle(th);
        return Math.max(th.getBoundingClientRect().width, min + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight));
      });
      /* 表格处于隐藏状态时宽度均为 0，等待显示后再测 */
      if (widths.every((w) => w < 1)) return;
      setColWidths(widths);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(table);
    return () => ro.disconnect();
  }, [headers, colMinWidths, colWidths.length]);

  const handleMouseDown = useCallback((e: React.MouseEvent, colIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).parentElement;
    if (!th) return;
    dragging.current = { colIndex, startX: e.clientX, startWidth: th.getBoundingClientRect().width };
    setResizingIdx(colIndex);
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    const handleMouseMove = (moveEvent: MouseEvent) => {
      const current = dragging.current;
      if (!current) return;
      const diff = moveEvent.clientX - current.startX;
      const nextWidth = Math.max(MIN_COL_WIDTH, current.startWidth + diff);
      if (nextWidth < current.startWidth) setColResized(true);
      /* 状态更新函数可能延后执行，列下标必须取闭包值，避免鼠标松开后 dragging 已置空 */
      setColWidths((prev) => {
        if (prev.length === 0) return prev;
        const next = [...prev];
        next[colIndex] = nextWidth;
        return next;
      });
    };
    const handleMouseUp = () => {
      dragging.current = null;
      setResizingIdx(null);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, []);

  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0);

  return (
    <HScrollBox className="table-wrapper">
      <table
        ref={tableRef}
        data-col-resized={colResized ? '1' : undefined}
        style={colWidths.length ? { width: totalWidth, minWidth: totalWidth, tableLayout: 'fixed' } : undefined}
      >
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i} style={colWidths[i] ? { width: colWidths[i], minWidth: colWidths[i] } : undefined}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>{h}</span>
                  {i < headers.length - 1 && (
                    <span
                      className={`pk-col-resizer${resizingIdx === i ? ' is-dragging' : ''}`}
                      title="拖拽调整列宽"
                      onMouseDown={(e) => handleMouseDown(e, i)}
                    />
                  )}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <Fragment key={ri}>
              {groupHeaders?.[ri] != null && (
                <tr>
                  <td colSpan={row.length} style={{ padding: 0, background: 'var(--color-neutral-50)' }}>{groupHeaders[ri]}</td>
                </tr>
              )}
              <tr>
                {row.map((cell, ci) => (
                  <td key={ci} style={colWidths[ci] ? { width: colWidths[ci], minWidth: colWidths[ci] } : undefined}>{cell}</td>
                ))}
              </tr>
              {expandedRows?.[ri] != null && (
                <tr>
                  <td colSpan={row.length} style={{ padding: 0, background: 'var(--color-neutral-50)' }}>{expandedRows[ri]}</td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </HScrollBox>
  );
}
