import { useRef } from 'react';
import { Alert, Button, Card, Select, Typography } from 'antd';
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
    <Card
      className="annotate-reader-card"
      title="章节正文（只读）"
      extra={
        <Select
          className="annotate-chapter-select"
          size="small"
          value={chapterNo}
          aria-label="章节"
          onChange={(value) => onChapterChange(Number(value))}
          disabled={!book || book.chapters.length === 0}
          options={(book?.chapters ?? []).map((chapter) => ({
            value: chapter.index,
            label: `第 ${chapter.index} 章 · ${chapter.title}`,
          }))}
        />
      }
    >
      <Typography.Paragraph type="secondary">
        在正文中拖动或双击选中文字，再在右侧批注面板中完成定位或引用。
      </Typography.Paragraph>
      <div className="chapter-reader">
        {missingMessage ? <Alert type="error" showIcon title={missingMessage} /> : null}
        {chapterError ? <ErrorNotice title="读取本机章节失败" error={chapterError} /> : null}
        {staleMessage ? <Alert type="error" showIcon title="章节内容与记录不一致" description={staleMessage} /> : null}
        {loading ? <Alert type="info" showIcon title="正在读取章节正文…" /> : null}
        {!loading && !chapterError && !missingMessage ? (
          <pre ref={preRef} className="chapter-pre" onMouseUp={captureSelection} onKeyUp={captureSelection}>
            {chapterText}
          </pre>
        ) : null}
      </div>
      <div className="selection-bar">
        {selection ? (
          <div className="selection-box">
            <div className="row-between">
              <strong className="small">
                已选：第 {selection.chapterIndex} 章
                {selection.cumStart !== null
                  ? ` · 累计第 ${selection.cumStart}${selection.cumEnd !== null && selection.cumEnd !== selection.cumStart ? `–${selection.cumEnd}` : ''} 字`
                  : ''}
              </strong>
              <Button size="small" onClick={() => onSelectionChange(null)}>
                清除选区
              </Button>
            </div>
            <blockquote className="quote-preview">{selection.quoteText}</blockquote>
            {selection.quoteText.length > 100 ? (
              <Alert
                type="error"
                showIcon
                title={`选区 ${selection.quoteText.length} 字，引文超过单条 100 字上限；保存将被拒绝，请缩小选区。`}
              />
            ) : null}
          </div>
        ) : (
          <Alert
            className="selection-empty"
            type="info"
            showIcon
            title="尚未选择文本"
            description="请在上方正文中拖动或双击选中一段文字。"
          />
        )}
      </div>
    </Card>
  );
};
