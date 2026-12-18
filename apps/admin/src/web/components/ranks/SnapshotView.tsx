import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Collapse } from 'antd';
import type { RankRecord } from '@webnovel/schema';
import type { BookDraftItemResult, RanksData } from '../../api.ts';
import { ApiError, collectRank, createBookDraftsFromRank, getRanks } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { LinkButton } from '../NavLink.tsx';
import { CollectPanel } from './CollectPanel.tsx';
import { RankRecordsTable } from './RankRecordsTable.tsx';
import { SourceStatusCard } from './SourceStatusCard.tsx';
import {
  boardOptionLabel,
  bookPlatformKey,
  matchesRankKeyword,
  periodTypeLabel,
  previousMonthValue,
  sourceLabel,
} from './rank-display.ts';
import {
  clearRankSelection,
  isMonthlyCollectibleBoard,
  readRankSelection,
  resolveBoardSelectionPeriod,
  writeRankSelection,
  type SelectionStorage,
} from './rank-selection.ts';

type RankFilters = { boardId: string | null; period: string | null };

const selectionStorage = (): SelectionStorage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const readInitialFilters = (): RankFilters => {
  const storage = selectionStorage();
  const stored = readRankSelection(storage, previousMonthValue());
  if (stored === null) {
    clearRankSelection(storage);
    return { boardId: null, period: null };
  }
  return { boardId: stored.boardId, period: stored.period };
};

const SOURCE_ORDER: RankRecord['sourceKind'][] = ['api', 'crawl', 'manual'];

const BatchDraftResults = ({ results, latestPeriod }: { results: BookDraftItemResult[]; latestPeriod: string | null }) => {
  const created = results.filter((item) => item.status === 'created');
  const linked = results.filter((item) => item.status === 'linked');
  const skipped = results.filter((item) => item.status === 'skipped');
  const failed = results.filter((item) => item.status === 'failed');
  const detailItems = [];
  if (skipped.length > 0) {
    detailItems.push({
      key: 'skipped',
      label: `跳过项（${skipped.length}）`,
      children: (
        <ul className="list-clean">
          {skipped.map((item, index) => (
            <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
              <strong>平台书号：{item.platformBookId}</strong>：{item.code ? `${item.code}：` : ''}
              {item.reason ?? '无说明'}
            </li>
          ))}
        </ul>
      ),
    });
  }
  if (failed.length > 0) {
    detailItems.push({
      key: 'failed',
      label: `失败项（${failed.length}）`,
      children: (
        <ul className="list-clean">
          {failed.map((item, index) => (
            <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
              <strong>平台书号：{item.platformBookId || '—'}</strong>：{item.code ? `${item.code}：` : ''}
              {item.reason ?? '无说明'}
            </li>
          ))}
        </ul>
      ),
    });
  }
  return (
    <Card title="抓取本期书目数据结果">
      <p className="small muted">
        字段取自所有已采快照中的最新一期（{latestPeriod ?? '—'}）；不自动补齐元数据。
      </p>
      <p>
        成功 {created.length} 条 / 已绑定 {linked.length} 条 / 跳过 {skipped.length} 条 / 失败 {failed.length} 条。
      </p>
      {created.length > 0 ? (
        <ul className="list-clean">
          {created.map((item, index) => (
            <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
              <strong>平台书号：{item.platformBookId}</strong>：已创建（来源期 {item.periodKey ?? latestPeriod ?? '—'}）
              {' · '}
              <LinkButton to={`/books/${encodeURIComponent(item.slug)}/edit`}>打开书目</LinkButton>
            </li>
          ))}
        </ul>
      ) : null}
      {linked.length > 0 ? (
        <ul className="list-clean">
          {linked.map((item, index) => (
            <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
              <strong>平台书号：{item.platformBookId}</strong>：已绑定已有书目（来源期 {item.periodKey ?? latestPeriod ?? '—'}）
              {' · '}
              <LinkButton to={`/books/${encodeURIComponent(item.slug)}/edit`}>打开书目</LinkButton>
            </li>
          ))}
        </ul>
      ) : null}
      {detailItems.length > 0 ? <Collapse ghost size="small" items={detailItems} /> : null}
    </Card>
  );
};

const SingleDraftResult = ({ item, latestPeriod }: { item: BookDraftItemResult; latestPeriod: string | null }) => {
  if (item.status === 'created') {
    return (
      <Alert
        className="section-alert"
        type="success"
        showIcon
        title="已生成书目草稿"
        description={`字段取自最新已采快照期 ${item.periodKey ?? latestPeriod ?? '—'}。`}
        action={<LinkButton to={`/books/${encodeURIComponent(item.slug)}/edit`}>去补齐元数据</LinkButton>}
      />
    );
  }
  if (item.status === 'linked') {
    return (
      <Alert
        className="section-alert"
        type="success"
        showIcon
        title="已绑定已有书目"
        description={`已为已有书目回填榜单绑定（字段取自最新已采快照期 ${item.periodKey ?? latestPeriod ?? '—'}）。`}
        action={<LinkButton to={`/books/${encodeURIComponent(item.slug)}/edit`}>打开书目</LinkButton>}
      />
    );
  }
  if (item.status === 'skipped') {
    return (
      <Alert
        className="section-alert"
        type="warning"
        showIcon
        title="已跳过该记录"
        description={`${item.code ? `${item.code}：` : ''}${item.reason ?? '已有同平台书籍书目或同编号书目，不覆盖。'}`}
      />
    );
  }
  return (
    <Alert
      className="section-alert"
      type="error"
      showIcon
      title="抓取书目数据失败"
      description={`${item.code ? `${item.code}：` : ''}${item.reason ?? '未知错误'}`}
    />
  );
};

export const SnapshotView = () => {
  const [filters, setFilters] = useState<RankFilters>(readInitialFilters);
  const [qInput, setQInput] = useState('');
  const [view, setView] = useState<RanksData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [collecting, setCollecting] = useState(false);
  const [collectMessage, setCollectMessage] = useState<string | null>(null);
  const [collectError, setCollectError] = useState<unknown>(null);
  const [shrinkReasons, setShrinkReasons] = useState<string[] | null>(null);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [singleResult, setSingleResult] = useState<BookDraftItemResult | null>(null);
  const [singleError, setSingleError] = useState<unknown>(null);
  const [batchGenerating, setBatchGenerating] = useState(false);
  const [batchResults, setBatchResults] = useState<BookDraftItemResult[] | null>(null);
  const [batchError, setBatchError] = useState<unknown>(null);
  const pendingBoardSave = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const requestedPeriod = filters.period === '' ? undefined : (filters.period ?? undefined);
    getRanks({
      board: filters.boardId ?? undefined,
      period: requestedPeriod,
    })
      .then((data) => {
        if (cancelled) return;
        setView(data);
        const selectedBoard = data.boards.find((board) => board.id === data.boardId);
        const maxPeriod = previousMonthValue();
        const normalizedPeriod = resolveBoardSelectionPeriod({
          board: selectedBoard,
          requestedPeriod: data.periodKey,
          latestPeriod: data.periods.at(-1) ?? null,
          maxPeriod,
        });
        if (pendingBoardSave.current === data.boardId) {
          pendingBoardSave.current = null;
          writeRankSelection(selectionStorage(), { boardId: data.boardId, period: normalizedPeriod });
        }
        if (selectedBoard && !isMonthlyCollectibleBoard(selectedBoard) && filters.period !== null) {
          writeRankSelection(selectionStorage(), { boardId: data.boardId, period: null });
          setFilters({ boardId: data.boardId, period: null });
        }
      })
      .catch((requestError: unknown) => {
        if (cancelled) return;
        if (requestError instanceof ApiError && requestError.code === '1001' && filters.boardId !== null) {
          pendingBoardSave.current = null;
          clearRankSelection(selectionStorage());
          setFilters({ boardId: null, period: null });
          return;
        }
        setView(null);
        setError(requestError);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters.boardId, filters.period, reloadToken]);

  const boards = view?.boards ?? [];
  const activeBoardId = filters.boardId ?? view?.boardId ?? '';
  const activeBoard = boards.find((board) => board.id === activeBoardId);
  const canCollect = isMonthlyCollectibleBoard(activeBoard);
  const periods = view?.periods ?? [];
  const latestPeriod = periods.at(-1) ?? null;
  const activePeriod = canCollect
    ? filters.period !== null
      ? filters.period
      : (view?.periodKey ?? (view ? previousMonthValue() : ''))
    : '';
  const hasSnapshot = activePeriod !== '' && periods.includes(activePeriod);
  const viewPlatformId = activeBoard?.platformId ?? '';
  const platformName = view?.platforms.find((platform) => platform.id === activeBoard?.platformId)?.name ?? activeBoard?.platformId ?? '';
  const singleBoardLabel =
    boards.length === 1 && activeBoard
      ? `榜单：${activeBoard.name}（${platformName} · ${periodTypeLabel(activeBoard.periodType)}）`
      : null;
  const filteredRecords = view && hasSnapshot ? view.records.filter((record) => matchesRankKeyword(record, qInput)) : [];

  const sourceKinds = [...new Set((view?.records ?? []).map((record) => record.sourceKind))].sort(
    (left, right) => SOURCE_ORDER.indexOf(left) - SOURCE_ORDER.indexOf(right),
  );
  const sourceSummary = sourceKinds.length > 1 ? `多来源并列：${sourceKinds.map(sourceLabel).join(' / ')}` : null;
  const multiSourceBookIds = new Set<string>();
  const sourceKindsByBook = new Map<string, Set<RankRecord['sourceKind']>>();
  for (const record of view?.records ?? []) {
    const kinds = sourceKindsByBook.get(record.platformBookId) ?? new Set<RankRecord['sourceKind']>();
    kinds.add(record.sourceKind);
    sourceKindsByBook.set(record.platformBookId, kinds);
  }
  for (const [platformBookId, kinds] of sourceKindsByBook) {
    if (kinds.size > 1) multiSourceBookIds.add(platformBookId);
  }

  const batchItems: Array<{ platformId: string; platformBookId: string }> = [];
  if (view && hasSnapshot && viewPlatformId !== '') {
    const seen = new Set<string>();
    for (const record of view.records) {
      if (record.bookId !== null) continue;
      const key = bookPlatformKey(viewPlatformId, record.platformBookId);
      if (seen.has(key)) continue;
      seen.add(key);
      batchItems.push({ platformId: viewPlatformId, platformBookId: record.platformBookId });
    }
  }
  const batchDisabledReason =
    activeBoardId === ''
      ? '请先选择榜单。'
      : activeBoard !== undefined && !canCollect
        ? '该榜暂不支持后台采集。'
        : activePeriod === ''
          ? '请先选择榜单与期号。'
          : !hasSnapshot
            ? '所选期尚无快照，无法抓取书目数据。'
            : batchItems.length === 0
              ? '本期记录均已有书目，无需抓取。'
              : null;
  const batchNote = `本期 ${batchItems.length} 条无书目记录可抓取；字段取自所有已采快照的最新一期（${latestPeriod ?? '—'}），不自动补齐元数据。`;

  const clearCollectNotice = (): void => {
    setCollectMessage(null);
    setCollectError(null);
    setShrinkReasons(null);
    setSingleResult(null);
    setSingleError(null);
    setBatchResults(null);
    setBatchError(null);
  };

  const handleBoardChange = (value: string): void => {
    clearCollectNotice();
    pendingBoardSave.current = value;
    setFilters({ boardId: value, period: null });
  };

  const handlePeriodChange = (value: string): void => {
    if (!canCollect) return;
    clearCollectNotice();
    setFilters((previous) => ({ ...previous, period: value }));
    const boardId = activeBoardId !== '' ? activeBoardId : (view?.boardId ?? '');
    if (value !== '' && boardId !== '') {
      writeRankSelection(selectionStorage(), { boardId, period: value });
    }
  };

  const runCollect = async (confirmShrink: boolean): Promise<void> => {
    if (!canCollect || activeBoardId === '' || activePeriod === '') return;
    setCollecting(true);
    setCollectError(null);
    setCollectMessage(null);
    if (!confirmShrink) setShrinkReasons(null);
    try {
      const result = await collectRank({
        boardId: activeBoardId,
        period: activePeriod,
        ...(confirmShrink ? { confirmShrink: true } : {}),
      });
      setShrinkReasons(null);
      setCollectMessage(
        result.status === 'written'
          ? `已写入 ${result.periodKey} 快照（${result.recordCount} 条）。`
          : `与既有快照一致（${result.periodKey}，${result.recordCount} 条），未写盘。`,
      );
      setFilters({ boardId: activeBoardId, period: result.periodKey });
      pendingBoardSave.current = null;
      writeRankSelection(selectionStorage(), { boardId: activeBoardId, period: result.periodKey });
      setReloadToken((value) => value + 1);
    } catch (requestError: unknown) {
      if (requestError instanceof ApiError && requestError.code === '1006' && requestError.data?.kind === 'shrink-refusal') {
        setShrinkReasons(requestError.data.reasons ?? []);
      } else {
        setShrinkReasons(null);
        setCollectError(requestError);
      }
    } finally {
      setCollecting(false);
    }
  };

  const handleGenerateOne = async (record: RankRecord): Promise<void> => {
    if (viewPlatformId === '' || record.platformBookId === '') return;
    const key = bookPlatformKey(viewPlatformId, record.platformBookId);
    setGeneratingKey(key);
    setSingleResult(null);
    setSingleError(null);
    try {
      const data = await createBookDraftsFromRank([
        { platformId: viewPlatformId, platformBookId: record.platformBookId },
      ]);
      const item = data.results[0];
      if (!item) throw new Error('未返回生成结果，请重试');
      setSingleResult(item);
      if (item.status === 'created' || item.status === 'linked') setReloadToken((value) => value + 1);
    } catch (requestError: unknown) {
      setSingleError(requestError);
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleBatchGenerate = async (): Promise<void> => {
    if (batchItems.length === 0 || activeBoardId === '' || activePeriod === '') return;
    setBatchGenerating(true);
    setBatchError(null);
    setBatchResults(null);
    try {
      const data = await createBookDraftsFromRank(batchItems);
      setBatchResults(data.results);
      setReloadToken((value) => value + 1);
    } catch (requestError: unknown) {
      setBatchError(requestError);
    } finally {
      setBatchGenerating(false);
    }
  };

  return (
    <div className="ranks-layout">
      <aside className="ranks-side">
        <CollectPanel
          boards={boards}
          platforms={view?.platforms ?? []}
          boardId={activeBoardId}
          singleBoardLabel={singleBoardLabel}
          onBoardChange={handleBoardChange}
          period={activePeriod}
          periodMax={previousMonthValue()}
          existingPeriods={periods}
          onPeriodChange={handlePeriodChange}
          q={qInput}
          onQChange={setQInput}
          hasSnapshot={hasSnapshot}
          loading={loading}
          collecting={collecting}
          message={collectMessage}
          error={collectError}
          shrinkReasons={shrinkReasons}
          onCollect={() => {
            void runCollect(false);
          }}
          onConfirmShrink={() => {
            void runCollect(true);
          }}
          onCancelShrink={() => setShrinkReasons(null)}
          batchNote={batchNote}
          batchDisabledReason={batchDisabledReason}
          batchGenerating={batchGenerating}
          onBatchGenerate={() => {
            void handleBatchGenerate();
          }}
        />
        <SourceStatusCard platforms={view?.platforms ?? []} onSynced={() => setReloadToken((value) => value + 1)} />
      </aside>

      <section className="ranks-main">
        {batchError ? <ErrorNotice title="抓取本期书目数据失败" error={batchError} /> : null}
        {batchResults ? <BatchDraftResults results={batchResults} latestPeriod={latestPeriod} /> : null}
        {singleError ? <ErrorNotice title="抓取书目数据失败" error={singleError} /> : null}
        {singleResult ? <SingleDraftResult item={singleResult} latestPeriod={latestPeriod} /> : null}
        {loading ? <Alert className="section-alert" type="info" showIcon title="正在读取榜单…" /> : null}
        {!loading && error ? (
          <Card>
            <ErrorNotice title="读取榜单失败" error={error} />
            <div className="row">
              <Button onClick={() => setReloadToken((value) => value + 1)}>重试</Button>
            </div>
          </Card>
        ) : null}
        {!loading && !error && view && !hasSnapshot ? (
          canCollect ? (
            <Card title={activePeriod !== '' ? `${activePeriod} 尚无快照` : '尚无快照'}>
              <div className="stack">
                <p className="page-lede">
                  {activePeriod !== ''
                    ? '当前榜单在该期没有已采集快照；固定采集 top100，采集约 40–55 秒。'
                    : '请先选择已结束月份期号，再采集该期榜单。'}
                </p>
                <div className="row">
                  <Button
                    type="primary"
                    onClick={() => {
                      void runCollect(false);
                    }}
                    loading={collecting}
                    disabled={collecting || activeBoardId === '' || activePeriod === ''}
                  >
                    {collecting ? '采集中，约 40–55 秒…' : '采集该期榜单'}
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card title={activeBoard ? boardOptionLabel(platformName, activeBoard.name) : '尚无快照'}>
              <p className="page-lede">该榜暂不支持后台采集，尚无快照。</p>
            </Card>
          )
        ) : null}
        {!loading && !error && view && hasSnapshot && filteredRecords.length === 0 ? (
          <Alert
            className="section-alert"
            type="info"
            showIcon
            title={qInput.trim() !== '' ? '该期没有匹配的记录。' : '该期快照没有记录。'}
          />
        ) : null}
        {!loading && !error && view && hasSnapshot && filteredRecords.length > 0 ? (
          <RankRecordsTable
            periodKey={view.periodKey ?? activePeriod}
            totalCount={view.records.length}
            records={filteredRecords}
            books={view.books}
            platformId={viewPlatformId}
            capturedAt={view.records[0]?.capturedAt ?? null}
            sourceSummary={sourceSummary}
            multiSourceBookIds={multiSourceBookIds}
            generatingKey={generatingKey}
            onGenerate={(record) => {
              void handleGenerateOne(record);
            }}
          />
        ) : null}
      </section>
    </div>
  );
};
