import { useRef, useState } from 'react';
import { Alert, Button, Card } from 'antd';
import type { BookFile } from '@webnovel/schema';
import { computeCumulative } from '../../annotate/coords.ts';
import type { Selection } from '../../annotate/model.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

const FONT_SIZE_KEY = 'wn-annotate-font-size';
const FONT_SIZE_DEFAULT = 18;
const FONT_SIZE_MIN = 14;
const FONT_SIZE_MAX = 28;
const FONT_SIZE_STEP = 2;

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

const isValidFontSize = (value: number): boolean =>
  Number.isInteger(value) &&
  value >= FONT_SIZE_MIN &&
  value <= FONT_SIZE_MAX &&
  (value - FONT_SIZE_MIN) % FONT_SIZE_STEP === 0;

const readFontSize = (): number => {
  try {
    const raw = window.localStorage.getItem(FONT_SIZE_KEY);
    if (raw === null) return FONT_SIZE_DEFAULT;
    const parsed = Number(raw);
    return isValidFontSize(parsed) ? parsed : FONT_SIZE_DEFAULT;
  } catch {
    return FONT_SIZE_DEFAULT;
  }
};

const writeFontSize = (value: number): void => {
  try {
    window.localStorage.setItem(FONT_SIZE_KEY, String(value));
  } catch {
    return;
  }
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
  const [fontSize, setFontSize] = useState<number>(readFontSize);
  const currentChapter = book?.chapters.find((chapter) => chapter.index === chapterNo) ?? null;
  const cardTitle = currentChapter?.title ?? '章节正文';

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

  const changeFontSize = (delta: number): void => {
    const next = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, fontSize + delta));
    if (next === fontSize) return;
    setFontSize(next);
    writeFontSize(next);
  };

  return (
    <Card className="annotate-reader-card" title={cardTitle}>
      {book && book.chapters.length > 0 ? (
        <div className="chapter-controls">
          <div className="chapter-selector" role="group" aria-label="章节选择">
            {book.chapters.map((chapter) => (
              <Button
                key={chapter.index}
                size="small"
                type={chapter.index === chapterNo ? 'primary' : 'default'}
                aria-label={`第 ${chapter.index} 章${chapter.title ? ` ${chapter.title}` : ''}`}
                aria-pressed={chapter.index === chapterNo}
                onClick={() => onChapterChange(chapter.index)}
              >
                {chapter.index}
              </Button>
            ))}
          </div>
          <div className="chapter-toolbar" role="toolbar" aria-label="阅读设置">
            <span className="label-text">字号</span>
            <Button
              size="small"
              aria-label="减小字号"
              disabled={fontSize <= FONT_SIZE_MIN}
              onClick={() => changeFontSize(-FONT_SIZE_STEP)}
            >
              A-
            </Button>
            <span className="chapter-font-value">{fontSize}px</span>
            <Button
              size="small"
              aria-label="增大字号"
              disabled={fontSize >= FONT_SIZE_MAX}
              onClick={() => changeFontSize(FONT_SIZE_STEP)}
            >
              A+
            </Button>
          </div>
        </div>
      ) : null}
      <div className="chapter-reader">
        {missingMessage ? <Alert type="error" showIcon title={missingMessage} /> : null}
        {chapterError ? <ErrorNotice title="读取本机章节失败" error={chapterError} /> : null}
        {staleMessage ? <Alert type="error" showIcon title="章节内容与记录不一致" description={staleMessage} /> : null}
        {loading ? <Alert type="info" showIcon title="正在读取章节正文…" /> : null}
        {!loading && !chapterError && !missingMessage ? (
          <pre
            ref={preRef}
            className={`chapter-pre chapter-pre-size-${fontSize}`}
            data-font-size={fontSize}
            onMouseUp={captureSelection}
            onKeyUp={captureSelection}
          >
            {chapterText}
          </pre>
        ) : null}
      </div>
      {selection ? (
        <div className="selection-bar">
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
        </div>
      ) : null}
    </Card>
  );
};
