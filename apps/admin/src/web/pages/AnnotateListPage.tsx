import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Input, Row, Select, Table, Tag, Typography, type TableProps } from 'antd';
import type { BookSummary, SampleStatus } from '../api.ts';
import { listBooks } from '../api.ts';
import { DIMENSIONS } from '../annotate/dimensions.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { LinkButton } from '../components/NavLink.tsx';
import {
  StatusBadge,
  formatBusinessTime,
  platformLabel,
  platformOptions,
  sampleReasonText,
} from '../components/StatusBadge.tsx';

const DIMENSION_COUNT = DIMENSIONS.length;

const STATUS_OPTIONS: Array<{ value: '' | SampleStatus; label: string }> = [
  { value: '', label: '全部' },
  { value: 'missing', label: '缺少状态' },
  { value: 'unqualified', label: '不合格' },
  { value: 'qualified', label: '合格' },
];

const COMPLETION_OPTIONS = [
  { value: '', label: '全部' },
  { value: 'incomplete', label: `未完成（<${DIMENSION_COUNT}）` },
  { value: 'complete', label: `已完成（=${DIMENSION_COUNT}）` },
];

type CompletionFilter = '' | 'incomplete' | 'complete';

const completionMatches = (count: number, completion: CompletionFilter): boolean => {
  if (completion === 'incomplete') return count < DIMENSION_COUNT;
  if (completion === 'complete') return count === DIMENSION_COUNT;
  return true;
};

const columns: TableProps<BookSummary>['columns'] = [
  {
    title: '书名 / 编号',
    dataIndex: 'title',
    key: 'title',
    width: 230,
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
    width: 110,
    render: (_, book) => platformLabel(book.platformId),
  },
  {
    title: '样本状态与原因',
    dataIndex: 'sampleStatus',
    key: 'sampleStatus',
    width: 300,
    render: (_, book) => (
      <div>
        <StatusBadge status={book.sampleStatus} />
        <span className="table-sub">{sampleReasonText(book.sampleReason)}</span>
      </div>
    ),
  },
  {
    title: '标注完成度',
    key: 'completion',
    width: 130,
    render: (_, book) => <Tag>已完成 {book.assessedDimensionCount}/{DIMENSION_COUNT}</Tag>,
  },
  {
    title: '结论 / 引文',
    key: 'counts',
    width: 110,
    render: (_, book) => `${book.observationCount} / ${book.evidenceCount}`,
  },
  {
    title: '更新时间',
    dataIndex: 'updatedAt',
    key: 'updatedAt',
    width: 160,
    render: (_, book) => formatBusinessTime(book.updatedAt),
  },
  {
    title: '操作',
    key: 'actions',
    width: 160,
    render: (_, book) => (
      <LinkButton to={`/novels/${encodeURIComponent(book.id)}/annotate`} kind="primary">
        进入标注工作台
      </LinkButton>
    ),
  },
];

export const AnnotateListPage = () => {
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState<'' | SampleStatus>('');
  const [completion, setCompletion] = useState<CompletionFilter>('');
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

  const hasActiveFilters = q.trim() !== '' || platform !== '' || status !== '' || completion !== '';
  const clearFilters = (): void => {
    setQ('');
    setPlatform('');
    setStatus('');
    setCompletion('');
  };
  const visibleBooks =
    books === null
      ? null
      : books.filter(
          (book) =>
            (status === '' || book.sampleStatus === status) &&
            completionMatches(book.assessedDimensionCount, completion),
        );

  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">标注工作台</h1>
        <p className="page-lede">展示全部书目的样本状态与标注完成度，进入单书后可阅读章节、填写维度表单并审核草稿。</p>
      </header>

      <Card>
        <div className="stack">
          <Row gutter={[16, 12]}>
            <Col span={8}>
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
            <Col span={6}>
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
            <Col span={5}>
              <div className="filter-field">
                <span className="label-text">样本状态</span>
                <Select value={status} onChange={(value) => setStatus(value as '' | SampleStatus)} options={STATUS_OPTIONS} />
              </div>
            </Col>
            <Col span={5}>
              <div className="filter-field">
                <span className="label-text">标注完成度</span>
                <Select
                  value={completion}
                  onChange={(value) => setCompletion(value as CompletionFilter)}
                  options={COMPLETION_OPTIONS}
                />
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

      {error ? <ErrorNotice title="读取标注列表失败" error={error} /> : null}

      {books === null && !error ? (
        <Alert className="section-alert" type="info" showIcon title="正在读取标注列表…" />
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
            scroll={{ x: 1180 }}
          />
        </Card>
      ) : null}
    </section>
  );
};
