import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Input, Row, Select, Table, Typography, type TableProps } from 'antd';
import type { BookSummary, SampleStatus } from '../api.ts';
import { listBooks } from '../api.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { LinkButton } from '../components/NavLink.tsx';
import {
  StatusBadge,
  formatBusinessTime,
  platformLabel,
  platformOptions,
  sampleReasonText,
} from '../components/StatusBadge.tsx';

const STATUS_OPTIONS: Array<{ value: '' | SampleStatus; label: string }> = [
  { value: '', label: '全部' },
  { value: 'missing', label: '缺少状态' },
  { value: 'unqualified', label: '不合格' },
  { value: 'qualified', label: '合格' },
];

const columns: TableProps<BookSummary>['columns'] = [
  {
    title: '书名 / 编号',
    dataIndex: 'title',
    key: 'title',
    width: 240,
    render: (_, book) => (
      <div>
        <Typography.Text strong>{book.title}</Typography.Text>
        <span className="table-sub mono">{book.id}</span>
      </div>
    ),
  },
  {
    title: '平台',
    dataIndex: 'platformId',
    key: 'platform',
    width: 120,
    render: (_, book) => platformLabel(book.platformId),
  },
  {
    title: '获取状态与原因',
    dataIndex: 'sampleStatus',
    key: 'sampleStatus',
    width: 360,
    render: (_, book) => (
      <div>
        <StatusBadge status={book.sampleStatus} />
        <span className="table-sub">{sampleReasonText(book.sampleReason)}</span>
      </div>
    ),
  },
  {
    title: '更新时间',
    dataIndex: 'updatedAt',
    key: 'updatedAt',
    width: 170,
    render: (_, book) => formatBusinessTime(book.updatedAt),
  },
  {
    title: '操作',
    key: 'actions',
    width: 190,
    render: (_, book) => (
      <LinkButton to={`/novels/${encodeURIComponent(book.id)}`} kind="primary">
        进入正文获取与切章
      </LinkButton>
    ),
  },
];

export const NovelListPage = () => {
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState<'' | SampleStatus>('');
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listBooks({ q: q.trim(), platform })
      .then((data) => {
        if (!cancelled) setBooks(data);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) {
          setBooks(null);
          setError(requestError);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [q, platform, refreshToken]);

  const hasActiveFilters = q.trim() !== '' || platform !== '' || status !== '';
  const clearFilters = (): void => {
    setQ('');
    setPlatform('');
    setStatus('');
  };
  const visibleBooks = books === null ? null : books.filter((book) => status === '' || book.sampleStatus === status);

  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">正文获取</h1>
        <p className="page-lede">展示全部书目的获取状态与本机语料情况；进入单书后可上传 TXT、下载整本 TXT、切章与校对。</p>
      </header>

      <Card>
        <div className="stack">
          <Row gutter={[16, 12]}>
            <Col span={10}>
              <div className="filter-field">
                <span className="label-text">搜索书名 / 作者</span>
                <Input
                  type="search"
                  allowClear
                  value={q}
                  onChange={(event) => setQ(event.target.value)}
                  placeholder="输入关键词"
                />
              </div>
            </Col>
            <Col span={7}>
              <div className="filter-field">
                <span className="label-text">平台</span>
                <Select
                  value={platform === '' ? undefined : platform}
                  onChange={(value) => setPlatform(value ?? '')}
                  options={platformOptions}
                  allowClear
                  placeholder="全部平台"
                />
              </div>
            </Col>
            <Col span={7}>
              <div className="filter-field">
                <span className="label-text">获取状态</span>
                <Select value={status} onChange={setStatus} options={STATUS_OPTIONS} />
              </div>
            </Col>
          </Row>
          <div className="row">
            <Button onClick={() => setRefreshToken((value) => value + 1)} loading={loading}>
              刷新
            </Button>
          </div>
        </div>
      </Card>

      {error ? <ErrorNotice title="读取正文获取列表失败" error={error} /> : null}

      {books === null && !error ? (
        <Alert className="section-alert" type="info" showIcon title="正在读取正文获取列表…" />
      ) : null}

      {visibleBooks !== null && visibleBooks.length === 0 ? (
        hasActiveFilters ? (
          <Alert
            className="section-alert"
            type="info"
            showIcon
            title="没有符合条件的书目。"
            action={<Button onClick={clearFilters}>清空筛选</Button>}
          />
        ) : (
          <Alert
            className="section-alert"
            type="info"
            showIcon
            title="事实源尚无书目"
            description="榜单是抽样框，需先在榜单页抓取榜单记录并生成书目。"
            action={<LinkButton to="/ranks" kind="primary">去榜单页</LinkButton>}
          />
        )
      ) : null}

      {visibleBooks !== null && visibleBooks.length > 0 ? (
        <Card>
          <Table<BookSummary>
            rowKey="id"
            columns={columns}
            dataSource={visibleBooks}
            pagination={false}
            size="small"
            loading={loading}
            scroll={{ x: 1080 }}
          />
        </Card>
      ) : null}
    </section>
  );
};
