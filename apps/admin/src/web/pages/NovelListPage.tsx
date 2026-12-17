import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Input, Row, Select, Table, Tooltip, type TableProps } from 'antd';
import { FileTextOutlined } from '@ant-design/icons';
import type { BookSummary, SampleStatus } from '../api.ts';
import { listBooks } from '../api.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { IconLinkButton, LinkButton } from '../components/NavLink.tsx';
import {
  SampleStageBadge,
  formatBusinessTime,
  platformLabel,
  platformOptions,
} from '../components/StatusBadge.tsx';

const STATUS_OPTIONS: Array<{ value: '' | SampleStatus; label: string }> = [
  { value: '', label: '全部' },
  { value: 'missing', label: '缺少状态' },
  { value: 'unqualified', label: '不合格' },
  { value: 'qualified', label: '合格' },
];

const columns: TableProps<BookSummary>['columns'] = [
  {
    title: '书名',
    dataIndex: 'title',
    key: 'title',
    width: 240,
    render: (_, book) => (
      <Tooltip title={book.title}>
        <strong className="book-title-text">{book.title}</strong>
      </Tooltip>
    ),
  },
  {
    title: '编号',
    dataIndex: 'id',
    key: 'id',
    width: 180,
    render: (_, book) => <span className="book-id-text">{book.id}</span>,
  },
  {
    title: '平台',
    dataIndex: 'platformId',
    key: 'platform',
    width: 110,
    render: (_, book) => platformLabel(book.platformId),
  },
  {
    title: '获取状态',
    dataIndex: 'sampleStage',
    key: 'sampleStatus',
    width: 110,
    render: (_, book) => <SampleStageBadge stage={book.sampleStage} reason={book.sampleReason} />,
  },
  {
    title: '操作',
    key: 'actions',
    width: 90,
    render: (_, book) => (
      <div className="list-actions">
        <IconLinkButton
          to={`/novels/${encodeURIComponent(book.id)}`}
          label="进入正文获取与切章"
          icon={<FileTextOutlined />}
          kind="primary"
        />
      </div>
    ),
  },
  {
    title: '更新时间',
    dataIndex: 'updatedAt',
    key: 'updatedAt',
    width: 150,
    render: (_, book) => formatBusinessTime(book.updatedAt),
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
            className="list-table"
            rowKey="id"
            columns={columns}
            dataSource={visibleBooks}
            pagination={false}
            size="small"
            loading={loading}
            scroll={{ x: 950 }}
          />
        </Card>
      ) : null}
    </section>
  );
};
