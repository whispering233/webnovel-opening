import { useEffect, useState } from 'react';
import { Alert, Button, Collapse, Input, Modal, Space, Table, Tag, Typography, type TableProps } from 'antd';
import type { DownloadSearchCandidate, DownloadSearchResult } from '../../api.ts';
import { ApiError, searchDownloadVersions } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

type DownloadSearchPanelProps = {
  bookId: string;
  bookTitle: string;
  searchable: boolean;
  hasLocalCorpus: boolean;
  disabled: boolean;
  downloadLabel: string;
  onDownload: (url: string) => Promise<void>;
};

type SearchResultView = {
  query: string;
  candidates: DownloadSearchCandidate[];
};

const candidateColumns: TableProps<DownloadSearchCandidate>['columns'] = [
  { title: '书名', dataIndex: 'title', key: 'title', width: 170 },
  {
    title: '来源',
    dataIndex: 'sourceLabel',
    key: 'sourceLabel',
    width: 96,
    render: (value: string) => <Tag>{value}</Tag>,
  },
  { title: '作者', dataIndex: 'author', key: 'author', width: 120, render: (value: string) => value || '—' },
  { title: '分类', dataIndex: 'category', key: 'category', width: 104, render: (value: string) => value || '—' },
  { title: '最新章节', dataIndex: 'latestChapter', key: 'latestChapter', ellipsis: true, render: (value: string) => value || '—' },
  { title: '更新时间', dataIndex: 'updatedAt', key: 'updatedAt', width: 84, render: (value: string) => value || '—' },
  {
    title: '匹配',
    key: 'match',
    width: 140,
    render: (_, candidate) => (
      <Space size={4} wrap>
        {candidate.titleMatch ? <Tag color="success">书名一致</Tag> : null}
        {candidate.authorMatch ? <Tag color="success">作者一致</Tag> : null}
        {!candidate.titleMatch && !candidate.authorMatch ? <Tag>未匹配</Tag> : null}
      </Space>
    ),
  },
];

const mismatchText = (candidate: DownloadSearchCandidate): string => {
  const parts = [
    candidate.titleMatch ? null : '书名与当前书目不一致',
    candidate.authorMatch ? null : '作者与当前书目不一致或当前书目缺少作者信息',
  ].filter((value): value is string => value !== null);
  return parts.join('；');
};

export const DownloadSearchPanel = ({
  bookId,
  bookTitle,
  searchable,
  hasLocalCorpus,
  disabled,
  downloadLabel,
  onDownload,
}: DownloadSearchPanelProps) => {
  const [query, setQuery] = useState(bookTitle);
  const [result, setResult] = useState<SearchResultView | null>(null);
  const [target, setTarget] = useState<DownloadSearchResult['target'] | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<unknown>(null);
  const [emptyQuery, setEmptyQuery] = useState<string | null>(null);
  const [partialNotice, setPartialNotice] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [cooldownNow, setCooldownNow] = useState(() => Date.now());
  const [confirmCandidate, setConfirmCandidate] = useState<DownloadSearchCandidate | null>(null);
  const [manualUrl, setManualUrl] = useState('');

  useEffect(() => {
    setQuery(bookTitle);
    setResult(null);
    setTarget(null);
    setSelectedKey(null);
    setSearching(false);
    setSearchError(null);
    setEmptyQuery(null);
    setPartialNotice(false);
    setCooldownUntil(null);
    setConfirmCandidate(null);
    setManualUrl('');
  }, [bookId, bookTitle]);

  const cooldownSeconds =
    cooldownUntil === null ? 0 : Math.max(0, Math.ceil((cooldownUntil - cooldownNow) / 1000));

  useEffect(() => {
    if (cooldownUntil === null) return;
    setCooldownNow(Date.now());
    const timer = window.setInterval(() => setCooldownNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  useEffect(() => {
    if (cooldownUntil !== null && cooldownSeconds === 0) setCooldownUntil(null);
  }, [cooldownSeconds, cooldownUntil]);

  const selectedCandidate = result?.candidates.find((candidate) => candidate.key === selectedKey) ?? null;
  const staleResult = result !== null && (searchError !== null || emptyQuery !== null);

  const executeSearch = async (): Promise<void> => {
    const trimmed = query.trim();
    if (trimmed === '') {
      setSearchError(new Error('请输入书名或作者'));
      return;
    }
    if (searching || disabled || cooldownSeconds > 0) return;
    setSearching(true);
    setSearchError(null);
    setEmptyQuery(null);
    setSelectedKey(null);
    setPartialNotice(false);
    try {
      const response = await searchDownloadVersions(bookId, { query: trimmed });
      setTarget(response.target);
      setPartialNotice(response.partial);
      setCooldownUntil(response.cooldownSeconds > 0 ? Date.now() + response.cooldownSeconds * 1000 : null);
      if (response.candidates.length === 0) {
        setResult(null);
        setEmptyQuery(response.query);
      } else {
        setResult({ query: response.query, candidates: response.candidates });
        const exact = response.candidates.filter((candidate) => candidate.titleMatch && candidate.authorMatch);
        setSelectedKey(exact.length === 1 ? (exact[0]?.key ?? null) : null);
      }
    } catch (error) {
      setSearchError(error);
      if (error instanceof ApiError && error.code === '1008') {
        const retry = error.data?.retryAfterSeconds;
        setCooldownUntil(Date.now() + (retry ?? 30) * 1000);
      } else {
        setCooldownUntil(null);
      }
    } finally {
      setSearching(false);
    }
  };

  const confirmDownload = (): void => {
    const candidate = confirmCandidate;
    setConfirmCandidate(null);
    if (candidate) void onDownload(candidate.bookUrl);
  };

  const manualPanel = (
    <Collapse
      className="download-manual-collapse"
      items={[
        {
          key: 'manual',
          label: '手动填写书籍页链接',
          children: (
            <div className="stack">
              <Input
                value={manualUrl}
                onChange={(event) => setManualUrl(event.target.value)}
                placeholder="粘贴书籍页链接"
                aria-label="书籍页 URL"
              />
              <div>
                <Button
                  onClick={() => void onDownload(manualUrl.trim())}
                  disabled={disabled || manualUrl.trim() === ''}
                >
                  {downloadLabel}
                </Button>
              </div>
            </div>
          ),
        },
      ]}
    />
  );

  return (
    <div className="stack">
      {searchable ? (
        <>
          <div className="stack">
            <Typography.Text>搜索书名或作者</Typography.Text>
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onPressEnter={() => void executeSearch()}
              maxLength={100}
              placeholder="输入书名或作者"
              aria-label="搜索书名或作者"
            />
            <Typography.Text type="secondary">默认使用当前书名，可改为作者名。</Typography.Text>
          </div>
          <Space wrap size={8} align="center">
            <Button
              type="primary"
              onClick={() => void executeSearch()}
              loading={searching}
              disabled={disabled || searching || cooldownSeconds > 0 || query.trim() === ''}
            >
              搜索可获取版本
            </Button>
            {cooldownSeconds > 0 ? (
              <Typography.Text type="secondary">搜索冷却中：{cooldownSeconds} 秒后可再次搜索</Typography.Text>
            ) : null}
          </Space>
          {searchError ? <ErrorNotice title="搜索失败" error={searchError} /> : null}
          {partialNotice && searchError === null ? (
            <Alert type="info" showIcon title="部分搜索源暂不可用" description="已显示当前可用来源的搜索结果。" />
          ) : null}
          {emptyQuery && searchError === null ? (
            <Alert
              type="info"
              showIcon
              title="没有找到匹配的版本"
              description="可修改书名或作者后重试，或展开下方「手动填写书籍页链接」。"
            />
          ) : null}
          {result ? (
            <div className="stack">
              <Typography.Text strong>
                {staleResult ? `上次搜索（${result.query}）` : `搜索结果（${result.query}）：${result.candidates.length} 条`}
              </Typography.Text>
              <Table<DownloadSearchCandidate>
                rowKey="key"
                columns={candidateColumns}
                dataSource={result.candidates}
                rowSelection={{
                  type: 'radio',
                  selectedRowKeys: selectedKey !== null ? [selectedKey] : [],
                  onChange: (keys) => setSelectedKey(keys.length > 0 ? String(keys[0]) : null),
                }}
                pagination={false}
                size="small"
                scroll={{ x: 820 }}
              />
              <div className="row-between">
                <Typography.Text type="secondary" className="small">
                  {selectedCandidate
                    ? `已选：《${selectedCandidate.title}》（${selectedCandidate.author || '未知作者'}）`
                    : '请选择一个候选版本'}
                </Typography.Text>
                <Button
                  type="primary"
                  onClick={() => setConfirmCandidate(selectedCandidate)}
                  disabled={disabled || selectedCandidate === null}
                >
                  获取所选版本
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      {manualPanel}
      <Modal
        open={confirmCandidate !== null}
        title="确认获取所选版本"
        okText="确认获取并清洗"
        cancelText="取消"
        onOk={confirmDownload}
        onCancel={() => setConfirmCandidate(null)}
        destroyOnHidden
      >
        {confirmCandidate ? (
          <div className="stack">
            <Typography.Text>
              当前书目：《{bookTitle}》
              {target && target.authors.length > 0 ? `（作者：${target.authors.join('、')}）` : ''}
            </Typography.Text>
            <Typography.Text>
              候选版本：《{confirmCandidate.title}》（作者：{confirmCandidate.author || '—'}；分类：
              {confirmCandidate.category || '—'}；最新章节：{confirmCandidate.latestChapter || '—'}；更新时间：
              {confirmCandidate.updatedAt || '—'}）
            </Typography.Text>
            {!confirmCandidate.titleMatch || !confirmCandidate.authorMatch ? (
              <Alert
                type="warning"
                showIcon
                title="候选与当前书目信息不完全一致"
                description={mismatchText(confirmCandidate)}
              />
            ) : null}
            {hasLocalCorpus ? (
              <Alert
                type="warning"
                showIcon
                title="本机已有语料"
                description="确认获取成功后将替换本机已有的原始文件与清洗底稿；失败会保留上一版可用文件。"
              />
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
};
