import { useState } from 'react';
import { Alert, Button, Card, Col, Collapse, Input, Row, Select, Table, Typography, type TableProps } from 'antd';
import type { RankHistoryBoard, RankHistoryData, RankRecordView } from '../../api.ts';
import { getRankHistory } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { LinkButton } from '../NavLink.tsx';
import { formatBusinessTime, platformLabel } from '../StatusBadge.tsx';
import { boardOptionLabel, sourceLabel } from './rank-display.ts';
import { RankHistoryChart } from './RankHistoryChart.tsx';

const detailColumns: TableProps<RankRecordView>['columns'] = [
  {
    title: '期号',
    dataIndex: 'periodKey',
    key: 'periodKey',
    width: 100,
    render: (_, record) => record.snapshotDate ?? record.periodKey ?? '—',
  },
  {
    title: '名次',
    dataIndex: 'rank',
    key: 'rank',
    width: 76,
    render: (_, record) => record.rank ?? '—',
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

const buildBoardFilterOptions = (boards: RankHistoryBoard[]) => {
  const groups = new Map<string, { label: string; options: Array<{ value: string; label: string }> }>();
  for (const board of boards) {
    if (board.periods.length === 0) continue;
    const group = groups.get(board.platformId) ?? { label: board.platformName, options: [] };
    group.options.push({ value: board.id, label: boardOptionLabel(board.platformName, board.name) });
    groups.set(board.platformId, group);
  }
  return [{ value: 'all', label: '全部榜单' }, ...groups.values()];
};

const groupRecordsByBoard = (
  records: RankRecordView[],
  boards: RankHistoryBoard[],
): Array<{ board: RankHistoryBoard; records: RankRecordView[] }> => {
  const boardMap = new Map(boards.map((board) => [board.id, board]));
  const order = new Map(boards.map((board, index) => [board.id, index]));
  const grouped = new Map<string, RankRecordView[]>();
  for (const record of records) {
    const list = grouped.get(record.boardId) ?? [];
    list.push(record);
    grouped.set(record.boardId, list);
  }
  return [...grouped.entries()]
    .sort(
      (left, right) =>
        (order.get(left[0]) ?? Number.MAX_SAFE_INTEGER) - (order.get(right[0]) ?? Number.MAX_SAFE_INTEGER) ||
        left[0].localeCompare(right[0]),
    )
    .map(([boardId, boardRecords]) => {
      const known = boardMap.get(boardId);
      if (known) return { board: known, records: boardRecords };
      const periods = [
        ...new Set(
          boardRecords
            .map((record) => record.snapshotDate ?? record.periodKey)
            .filter((key): key is string => key !== null),
        ),
      ].sort();
      return {
        board: { id: boardId, platformId: '', platformName: '', name: boardId, periodType: 'unknown', periods },
        records: boardRecords,
      };
    });
};

const BookBoardSection = ({ board, records }: { board: RankHistoryBoard; records: RankRecordView[] }) => (
  <section className="rank-history-section">
    <Typography.Text strong>{boardOptionLabel(board.platformName, board.name)}</Typography.Text>
    <RankHistoryChart
      periods={board.periods}
      records={records}
      snapshotDateMode={board.periodType === 'rolling' || board.periodType === 'unknown'}
    />
    <Collapse
      ghost
      size="small"
      items={[
        {
          key: 'detail',
          label: `数据明细（${records.length} 条）`,
          children: (
            <div className="table-wrap history-table">
              <Table<RankRecordView>
                rowKey={(record) =>
                  `${board.id}-${record.platformBookId}-${record.snapshotDate ?? record.periodKey ?? ''}-${record.sourceKind}-${record.capturedAt}`
                }
                columns={detailColumns}
                dataSource={records}
                pagination={false}
                size="small"
              />
            </div>
          ),
        },
      ]}
    />
  </section>
);

export const HistoryView = () => {
  const [qInput, setQInput] = useState('');
  const [selectedBoard, setSelectedBoard] = useState<string | null>(null);
  const [lastKeyword, setLastKeyword] = useState('');
  const [data, setData] = useState<RankHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const fetchHistory = async (keyword: string, boardId: string | null): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await getRankHistory(keyword, boardId ?? undefined);
      setData(result);
    } catch (requestError) {
      setData(null);
      setError(requestError);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (): Promise<void> => {
    const keyword = qInput.trim();
    if (keyword === '') {
      setLocalError('请输入书名、作者或平台书号');
      setError(null);
      setData(null);
      setLastKeyword('');
      return;
    }
    setLocalError(null);
    setLastKeyword(keyword);
    await fetchHistory(keyword, selectedBoard);
  };

  const handleBoardFilterChange = (value: string): void => {
    const next = value === 'all' ? null : value;
    setSelectedBoard(next);
    if (lastKeyword !== '') void fetchHistory(lastKeyword, next);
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
            <Col span={12}>
              <div className="filter-field">
                <span className="label-text">榜单</span>
                <Select
                  value={selectedBoard ?? 'all'}
                  onChange={handleBoardFilterChange}
                  options={buildBoardFilterOptions(data?.boards ?? [])}
                  disabled={loading}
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
              {groupRecordsByBoard(book.records, data.boards).map(({ board, records }) => (
                <BookBoardSection key={board.id} board={board} records={records} />
              ))}
            </Card>
          ))}
        </>
      ) : null}
    </>
  );
};
