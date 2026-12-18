import { useEffect, useState } from 'react';
import { Alert, App as AntdApp, Button, Card, Col, Input, Popconfirm, Row, Select, Table, Tag, Tooltip, type TableProps } from 'antd';
import { DeleteOutlined, EditOutlined, FileTextOutlined, HighlightOutlined, ReloadOutlined } from '@ant-design/icons';
import type { BookSummary, SampleStatus } from '../api.ts';
import { ApiError, deleteBook, listBooks } from '../api.ts';
import { DIMENSIONS } from '../annotate/dimensions.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { IconLinkButton, LinkButton } from '../components/NavLink.tsx';
import {
  SampleStageBadge,
  formatBusinessTime,
  platformLabel,
  platformOptions,
  tierLabel,
} from '../components/StatusBadge.tsx';

const TIERS = [
  { value: '', label: '全部分层' },
  { value: 'head', label: '头部' },
  { value: 'waist', label: '腰部' },
  { value: 'tail', label: '尾部' },
  { value: 'untiered', label: '未分层' },
];

const STATUS_OPTIONS: Array<{ value: '' | SampleStatus; label: string }> = [
  { value: '', label: '全部' },
  { value: 'missing', label: '缺少状态' },
  { value: 'unqualified', label: '不合格' },
  { value: 'qualified', label: '合格' },
];

const DIMENSION_COUNT = DIMENSIONS.length;

type CompletionFilter = '' | 'incomplete' | 'complete';

const COMPLETION_OPTIONS = [
  { value: '', label: '全部' },
  { value: 'incomplete', label: `未完成（<${DIMENSION_COUNT}）` },
  { value: 'complete', label: `已完成（=${DIMENSION_COUNT}）` },
];

const completionMatches = (count: number, completion: CompletionFilter): boolean => {
  if (completion === 'incomplete') return count < DIMENSION_COUNT;
  if (completion === 'complete') return count === DIMENSION_COUNT;
  return true;
};

type PrimaryAction = 'edit' | 'novel' | 'annotate';

const primaryActionOf = (book: BookSummary): PrimaryAction => {
  if (book.sampleStage !== 'qualified') return 'novel';
  if (book.observationCount === 0) return 'annotate';
  return 'edit';
};

const buildColumns = (input: {
  deletingId: string | null;
  onDelete: (book: BookSummary) => void;
}): TableProps<BookSummary>['columns'] => [
  {
    title: '书名',
    dataIndex: 'title',
    key: 'title',
    width: 220,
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
    title: '分层',
    dataIndex: 'importanceTier',
    key: 'tier',
    width: 80,
    render: (_, book) => tierLabel(book.importanceTier),
  },
  {
    title: '样本状态',
    dataIndex: 'sampleStage',
    key: 'sampleStatus',
    width: 110,
    render: (_, book) => <SampleStageBadge stage={book.sampleStage} reason={book.sampleReason} />,
  },
  {
    title: '标注完成度',
    key: 'completion',
    width: 130,
    render: (_, book) => <Tag>已完成 {book.assessedDimensionCount}/{DIMENSION_COUNT}</Tag>,
  },
  {
    title: '操作',
    key: 'actions',
    width: 180,
    render: (_, book) => {
      const primary = primaryActionOf(book);
      return (
        <div className="list-actions">
          <IconLinkButton
            to={`/books/${encodeURIComponent(book.id)}/edit`}
            label="编辑"
            icon={<EditOutlined />}
            kind={primary === 'edit' ? 'primary' : 'default'}
          />
          <IconLinkButton
            to={`/novels/${encodeURIComponent(book.id)}`}
            label="正文获取与切章"
            icon={<FileTextOutlined />}
            kind={primary === 'novel' ? 'primary' : 'default'}
          />
          <IconLinkButton
            to={`/novels/${encodeURIComponent(book.id)}/annotate`}
            label="标注工作台"
            icon={<HighlightOutlined />}
            kind={primary === 'annotate' ? 'primary' : 'default'}
          />
          <IconLinkButton
            to={`/novels/${encodeURIComponent(book.id)}?focus=download`}
            label="重新抓取"
            icon={<ReloadOutlined />}
          />
          <Tooltip title="删除书目">
            <span>
              <Popconfirm
                title={`删除《${book.title}》？`}
                description="将删除该书目、评述与本机语料/切章产物/草稿；榜单历史保留并解除绑定。若仍被综述或其他评述引用，将无法删除。"
                okText="删除"
                cancelText="取消"
                okButtonProps={{ danger: true, loading: input.deletingId === book.id }}
                onConfirm={() => input.onDelete(book)}
                disabled={input.deletingId === book.id}
              >
                <Button
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  aria-label={`删除书目：${book.title}`}
                  loading={input.deletingId === book.id}
                />
              </Popconfirm>
            </span>
          </Tooltip>
        </div>
      );
    },
  },
  {
    title: '更新时间',
    dataIndex: 'updatedAt',
    key: 'updatedAt',
    width: 150,
    render: (_, book) => formatBusinessTime(book.updatedAt),
  },
];

export const BooksPage = () => {
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState('');
  const [tier, setTier] = useState('');
  const [status, setStatus] = useState<'' | SampleStatus>('');
  const [completion, setCompletion] = useState<CompletionFilter>('');
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const { message } = AntdApp.useApp();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listBooks({ q: q.trim(), platform, tier })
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
  }, [q, platform, tier, refreshToken]);

  const hasActiveFilters = q.trim() !== '' || platform !== '' || tier !== '' || status !== '' || completion !== '';
  const clearFilters = (): void => {
    setQ('');
    setPlatform('');
    setTier('');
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

  const handleDelete = async (book: BookSummary): Promise<void> => {
    setDeletingId(book.id);
    setDeleteError(null);
    try {
      const result = await deleteBook(book.id);
      message.success(
        result.unboundRankRecords > 0
          ? `已删除《${book.title}》，并解除 ${result.unboundRankRecords} 条榜单绑定。`
          : `已删除《${book.title}》。`,
      );
      setRefreshToken((value) => value + 1);
    } catch (requestError: unknown) {
      setDeleteError(requestError);
    } finally {
      setDeletingId(null);
    }
  };
  const columns = buildColumns({
    deletingId,
    onDelete: (book) => {
      void handleDelete(book);
    },
  });

  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">书目列表</h1>
        <p className="page-lede">浏览事实源书目、样本状态与标注完成度，按状态突出下一步主操作。</p>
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
                <span className="label-text">重要性分层</span>
                <Select value={tier} onChange={setTier} options={TIERS} />
              </div>
            </Col>
          </Row>
          <Row gutter={[16, 12]}>
            <Col span={7}>
              <div className="filter-field">
                <span className="label-text">样本状态</span>
                <Select value={status} onChange={(value) => setStatus(value as '' | SampleStatus)} options={STATUS_OPTIONS} />
              </div>
            </Col>
            <Col span={7}>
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

      {error ? <ErrorNotice title="读取书目失败" error={error} /> : null}
      {deleteError ? (
        deleteError instanceof ApiError && deleteError.code === '1005' ? (
          <Alert
            className="section-alert"
            type="error"
            showIcon
            title="无法删除书目"
            description="该书仍被综述或其他评述引用，请先移除引用后再试。"
          />
        ) : (
          <ErrorNotice title="删除书目失败" error={deleteError} />
        )
      ) : null}

      {books === null && !error ? <Alert className="section-alert" type="info" showIcon title="正在读取书目…" /> : null}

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
            scroll={{ x: 1240 }}
          />
        </Card>
      ) : null}
    </section>
  );
};
