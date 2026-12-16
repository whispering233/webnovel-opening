import { useState } from 'react';
import { Alert, Button, Card, Col, Input, Row, Table, Typography, type TableProps } from 'antd';
import type { RankRecord } from '@webnovel/schema';
import type { RankHistoryData } from '../../api.ts';
import { getRankHistory } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { LinkButton } from '../NavLink.tsx';
import { formatBusinessTime, platformLabel } from '../StatusBadge.tsx';
import { sourceLabel } from './rank-display.ts';

const recordColumns: TableProps<RankRecord>['columns'] = [
  {
    title: '期号',
    dataIndex: 'periodKey',
    key: 'periodKey',
    width: 100,
    render: (_, record) => record.periodKey ?? '—',
  },
  {
    title: '名次',
    dataIndex: 'rank',
    key: 'rank',
    width: 76,
    render: (_, record) => record.rank ?? '—',
  },
  {
    title: '书名',
    dataIndex: 'platformTitle',
    key: 'platformTitle',
    render: (_, record) => <span className="cell-wrap">{record.platformTitle ?? '—'}</span>,
  },
  {
    title: '来源',
    dataIndex: 'sourceKind',
    key: 'sourceKind',
    width: 100,
    render: (_, record) => sourceLabel(record.sourceKind),
  },
  {
    title: '采集时间',
    dataIndex: 'capturedAt',
    key: 'capturedAt',
    width: 170,
    render: (_, record) => formatBusinessTime(record.capturedAt),
  },
];

export const HistoryView = () => {
  const [qInput, setQInput] = useState('');
  const [data, setData] = useState<RankHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSearch = async (): Promise<void> => {
    const keyword = qInput.trim();
    if (keyword === '') {
      setLocalError('请输入书名、作者或平台书号');
      setError(null);
      setData(null);
      return;
    }
    setLocalError(null);
    setLoading(true);
    setError(null);
    try {
      const result = await getRankHistory(keyword);
      setData(result);
    } catch (requestError) {
      setData(null);
      setError(requestError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Card>
        <div className="stack">
          <Row gutter={[16, 12]}>
            <Col span={12}>
              <div className="filter-field">
                <span className="label-text">书名 / 作者 / 平台书号</span>
                <Input
                  type="search"
                  value={qInput}
                  onChange={(event) => setQInput(event.target.value)}
                  placeholder="输入关键词"
                  allowClear
                />
              </div>
            </Col>
          </Row>
          <div className="row">
            <Button
              type="primary"
              onClick={() => {
                void handleSearch();
              }}
              loading={loading}
            >
              查询
            </Button>
          </div>
        </div>
      </Card>

      {localError ? <Alert className="section-alert" type="warning" showIcon title={localError} /> : null}
      {error ? <ErrorNotice title="查询按书历史失败" error={error} /> : null}
      {!data && !error && !localError ? (
        <Alert className="section-alert" type="info" showIcon title="输入书名、作者或平台书号，查看单本书各期名次。" />
      ) : null}
      {data && data.books.length === 0 ? (
        <Alert className="section-alert" type="info" showIcon title="没有匹配的榜单记录。" />
      ) : null}
      {data && data.books.length > 0 ? (
        <>
          <Alert
            className="section-alert"
            type="info"
            showIcon
            title={`匹配 ${data.matchedBooks} 本${data.truncated ? '，仅显示前 50 本，请缩小关键词' : ''}。`}
          />
          {data.books.map((book) => (
            <Card key={`${book.platformId}:${book.platformBookId}`}>
              <div className="row-between">
                <div>
                  <Typography.Text strong>{book.platformTitle ?? '—'}</Typography.Text>
                  <span className="table-sub">
                    {platformLabel(book.platformId)} · 平台书号：{book.platformBookId} · 作者：{book.platformAuthorName ?? '—'}
                  </span>
                </div>
                <div className="row">
                  {book.bookId ? (
                    <LinkButton to={`/books/${encodeURIComponent(book.bookId)}/edit`}>打开书目</LinkButton>
                  ) : (
                    <span className="table-sub">未绑定书目</span>
                  )}
                </div>
              </div>
              <div className="table-wrap history-table">
                <Table<RankRecord>
                  rowKey={(record) => `${record.periodKey ?? ''}-${record.sourceKind}-${record.capturedAt}-${record.platformTitle ?? ''}`}
                  columns={recordColumns}
                  dataSource={book.records}
                  pagination={false}
                  size="small"
                />
              </div>
            </Card>
          ))}
        </>
      ) : null}
    </>
  );
};
