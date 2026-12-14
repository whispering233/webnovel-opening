import { useRef } from 'react';
import type { BookFile } from '@webnovel/schema';
import { computeCumulative } from '../../annotate/coords.ts';
import type { Selection } from '../../annotate/model.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

type ChapterPaneProps = {
  book: BookFile | null;
  chapterNo: number;
  chapterText: string;
  chapterError: unknown;
  staleMessage: string | null;
  missingMessage: string | null;
  loading: boolean;
  selection: Selection | null;
  onChapterChange: (chapterNo: number) => void;
  onSelectionChange: (selection: Selection | null) => void;
};

export const ChapterPane = ({
  book,
  chapterNo,
  chapterText,
  chapterError,
  staleMessage,
  missingMessage,
  loading,
  selection,
  onChapterChange,
  onSelectionChange,
}: ChapterPaneProps) => {
  const preRef = useRef<HTMLPreElement>(null);

  const captureSelection = (): void => {
    if (!book || chapterText === '' || !preRef.current) return;
    const selectionObject = window.getSelection();
    if (!selectionObject || selectionObject.rangeCount === 0 || selectionObject.isCollapsed) return;
    const range = selectionObject.getRangeAt(0);
    const pre = preRef.current;
    if (!pre.contains(range.startContainer) || !pre.contains(range.endContainer)) return;
    const startRange = document.createRange();
    startRange.selectNodeContents(pre);
    startRange.setEnd(range.startContainer, range.startOffset);
    const startChar = startRange.toString().length;
    const endChar = startChar + range.toString().length;
    if (endChar <= startChar) {
      onSelectionChange(null);
      return;
    }
    const quoteText = chapterText.slice(startChar, endChar);
    const cumStart = computeCumulative({ book, chapterIndex: chapterNo, offset: startChar, chapterText });
    const cumEnd = computeCumulative({ book, chapterIndex: chapterNo, offset: endChar, chapterText });
    onSelectionChange({ chapterIndex: chapterNo, startChar, endChar, quoteText, cumStart, cumEnd });
  };

  return (
    <div className="card annotate-left">
      <div className="row-between">
        <h2 className="card-title">章节正文（只读）</h2>
        <label className="row small">
          <span className="label-text">章节</span>
          <select
            value={chapterNo}
            onChange={(event) => onChapterChange(Number(event.target.value))}
            disabled={!book || book.chapters.length === 0}
          >
            {(book?.chapters ?? []).map((chapter) => (
              <option key={chapter.index} value={chapter.index}>
                第 {chapter.index} 章 · {chapter.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="small muted">
        选中文本后，在右侧位置型维度点击「单点定位」或「区间定位」。文件偏移相对本机 <code>NN.txt</code>（含空白），累计坐标按非空白字符累计。
      </p>
      {missingMessage ? <div className="notice notice-error">{missingMessage}</div> : null}
      {chapterError ? <ErrorNotice title="读取本机章节失败" error={chapterError} /> : null}
      {staleMessage ? (
        <div className="notice notice-error" role="alert">
          <p className="notice-title">冻结章节指纹不匹配</p>
          <p>{staleMessage}</p>
        </div>
      ) : null}
      {loading ? <p className="hint-box">正在读取章节正文…</p> : null}
      {!loading && !chapterError && !missingMessage ? (
        <pre ref={preRef} className="chapter-pre" onMouseUp={captureSelection} onKeyUp={captureSelection}>
          {chapterText}
        </pre>
      ) : null}
      {selection ? (
        <div className="selection-box">
          <div className="row-between">
            <strong className="small">
              已选：第 {selection.chapterIndex} 章 · 文件偏移 {selection.startChar}–{selection.endChar} · 累计{' '}
              {selection.cumStart ?? '—'}–{selection.cumEnd ?? '—'} 字
            </strong>
            <button type="button" className="button button-small" onClick={() => onSelectionChange(null)}>
              清除选区
            </button>
          </div>
          <blockquote className="quote-preview">{selection.quoteText}</blockquote>
          {selection.quoteText.length > 100 ? (
            <p className="notice notice-error">选区 {selection.quoteText.length} 字，引文超过单条 100 字上限；保存将被拒绝，请缩小选区。</p>
          ) : null}
        </div>
      ) : (
        <p className="hint-box">尚未选择文本。请在上方正文中拖动或双击选中一段文字。</p>
      )}
    </div>
  );
};
