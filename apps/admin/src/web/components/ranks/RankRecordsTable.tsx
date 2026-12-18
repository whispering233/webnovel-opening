import type { MouseEvent } from 'react';
import { Button, Card, Table, Tag, type TableProps } from 'antd';
import { BookOutlined, FileAddOutlined } from '@ant-design/icons';
import type { RankRecordView, RankSnapshotBook } from '../../api.ts';
import { navigate } from '../../router.ts';
import { formatBusinessTime } from '../StatusBadge.tsx';
import { bookPlatformKey, sourceAbbr, sourceLabel, statusLabel } from './rank-display.ts';

type RankRecordsTableProps = {
  snapshotKey: string;
  snapshotDateMode?: boolean;
  totalCount: number;
  records: RankRecordView[];
  books: RankSnapshotBook[];
  platformId: string;
  capturedAt: string | null;
  sourceSummary: string | null;
  multiSourceBookIds: Set<string>;
  generatingKey: string | null;
  onGenerate: (record: RankRecordView) => void;
};

const BookOpenLink = ({ to, label }: { to: string; label: string }) => {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <Button
      size="small"
      icon={<BookOutlined />}
      href={to}
      title={`打开书目：${label}`}
      aria-label={`打开书目：${label}`}
      onClick={handleClick}
    />
  );
};

export const RankRecordsTable = ({
  snapshotKey,
  snapshotDateMode = false,
  totalCount,
  records,
  books,
  platformId,
  capturedAt,
  sourceSummary,
  multiSourceBookIds,
  generatingKey,
  onGenerate,
}: RankRecordsTableProps) => {
  const bookMap = new Map(books.map((book) => [book.id, book]));
  const columns: TableProps<RankRecordView>['columns'] = [
    {
      title: '名次',
      key: 'rank',
      width: 56,
      className: 'rank-col-rank',
      render: (_, record) => (
        <span className="rank-cell-text" title={record.rank === null ? undefined : String(record.rank)}>
          {record.rank ?? '—'}
        </span>
      ),
    },
    {
      title: '书名',
      key: 'title',
      render: (_, record) => {
        const title = record.platformTitle ?? '—';
        const multiSource = multiSourceBookIds.has(record.platformBookId);
        return (
          <span className="rank-title-wrap">
            <span className="rank-title-text" title={record.platformTitle ?? undefined}>
              {title}
            </span>
            {multiSource ? (
              <Tag variant="outlined" className="source-badge" title={sourceLabel(record.sourceKind)}>
                {sourceAbbr(record.sourceKind)}
              </Tag>
            ) : null}
          </span>
        );
      },
    },
    {
      title: '作者',
      key: 'author',
      width: 120,
      className: 'rank-col-author',
      render: (_, record) => (
        <span className="rank-cell-text" title={record.platformAuthorName ?? undefined}>
          {record.platformAuthorName ?? '—'}
        </span>
      ),
    },
    {
      title: '分类',
      key: 'category',
      width: 130,
      className: 'rank-col-category',
      render: (_, record) => {
        const category = record.platformCategory.length > 0 ? record.platformCategory.join(' / ') : '—';
        return (
          <span className="rank-cell-text" title={category === '—' ? undefined : category}>
            {category}
          </span>
        );
      },
    },
    {
      title: '连载状态',
      key: 'status',
      width: 76,
      className: 'rank-col-status',
      render: (_, record) => <span className="rank-cell-text">{statusLabel(record.platformStatus)}</span>,
    },
    {
      title: '书目状态',
      key: 'books',
      width: 88,
      align: 'center',
      className: 'rank-col-books',
      render: (_, record) => {
        const boundBook = record.bookId ? bookMap.get(record.bookId) : undefined;
        const bookLabel = boundBook?.title ?? record.bookId ?? '';
        const rowKey = bookPlatformKey(platformId, record.platformBookId);
        const busy = generatingKey !== null;
        const rowBusy = generatingKey === rowKey;
        if (record.bookId) {
          return <BookOpenLink to={`/books/${encodeURIComponent(record.bookId)}/edit`} label={bookLabel} />;
        }
        return (
          <Button
            size="small"
            icon={<FileAddOutlined />}
            title={`抓取书目数据：${record.platformTitle ?? record.platformBookId}`}
            aria-label={`抓取书目数据：${record.platformTitle ?? record.platformBookId}`}
            aria-busy={rowBusy}
            loading={rowBusy}
            onClick={() => onGenerate(record)}
            disabled={platformId === '' || busy}
          />
        );
      },
    },
  ];

  return (
    <Card
      className="ranks-table-card"
      title={`${snapshotKey} 快照${snapshotDateMode ? '（无固定周期）' : ''}`}
      extra={
        <span className="muted small">
          {records.length === totalCount ? `共 ${totalCount} 条` : `筛选 ${records.length} / ${totalCount} 条`}
          {' · '}抓取时间：{formatBusinessTime(capturedAt)}
        </span>
      }
    >
      {sourceSummary ? <p className="small muted ranks-source-summary">{sourceSummary}</p> : null}
      <Table<RankRecordView>
        rowKey={(record) => `${platformId}:${record.platformBookId}:${record.snapshotDate ?? ''}:${record.sourceKind}:${record.capturedAt}`}
        columns={columns}
        dataSource={records}
        pagination={false}
        size="small"
        tableLayout="fixed"
        scroll={{ x: 720, y: 'calc(100vh - 320px)' }}
      />
    </Card>
  );
};
