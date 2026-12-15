import { useEffect, useState } from 'react';
import type { RankRecord } from '@webnovel/schema';
import type { BookDraftItemResult, RanksData } from '../../api.ts';
import { ApiError, collectRank, createBookDraftsFromRank, getRanks } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { NavLink } from '../NavLink.tsx';
import { CollectPanel } from './CollectPanel.tsx';
import { RankRecordsTable } from './RankRecordsTable.tsx';
import { SourceStatusCard } from './SourceStatusCard.tsx';
import {
  bookPlatformKey,
  matchesRankKeyword,
  periodTypeLabel,
  previousMonthValue,
  sourceLabel,
} from './rank-display.ts';

type RankFilters = { boardId: string | null; period: string | null };

const SOURCE_ORDER: RankRecord['sourceKind'][] = ['api', 'crawl', 'manual'];

const resultStatusText = (status: BookDraftItemResult['status']): string => {
  if (status === 'created') return '已创建';
  if (status === 'skipped') return '已跳过';
  return '失败';
};

const BatchDraftResults = ({ results, latestPeriod }: { results: BookDraftItemResult[]; latestPeriod: string | null }) => {
  const created = results.filter((item) => item.status === 'created');
  const skipped = results.filter((item) => item.status === 'skipped');
  const failed = results.filter((item) => item.status === 'failed');
  return (
    <div className="card">
      <h2 className="card-title">抓取本期书目数据结果</h2>
      <p className="small muted">
        字段取自所有已采快照中的最新一期（{latestPeriod ?? '—'}）；不自动补齐元数据。
      </p>
      <p>
        成功 {created.length} 条 / 跳过 {skipped.length} 条 / 失败 {failed.length} 条。
      </p>
      {created.length > 0 ? (
        <ul className="list-clean">
          {created.map((item, index) => (
            <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
              <strong>{item.slug}</strong>：
              {resultStatusText(item.status)}（{item.platformId}/{item.platformBookId}，来源期 {item.periodKey ?? latestPeriod ?? '—'}）
              {' · '}
              <NavLink to={`/books/${encodeURIComponent(item.slug)}/edit`}>打开书目</NavLink>
            </li>
          ))}
        </ul>
      ) : null}
      {skipped.length > 0 ? (
        <details className="batch-result-details">
          <summary>跳过项（{skipped.length}）</summary>
          <ul className="list-clean">
            {skipped.map((item, index) => (
              <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
                <strong>{item.slug}</strong>：{item.code ? `${item.code}：` : ''}
                {item.reason ?? '无说明'}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {failed.length > 0 ? (
        <details className="batch-result-details">
          <summary>失败项（{failed.length}）</summary>
          <ul className="list-clean">
            {failed.map((item, index) => (
              <li key={`${item.platformId}-${item.platformBookId}-${item.slug}-${index}`}>
                <strong>{item.slug || `${item.platformId}/${item.platformBookId}`}</strong>：
                {item.code ? `${item.code}：` : ''}
                {item.reason ?? '无说明'}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
};

const SingleDraftResult = ({ item, latestPeriod }: { item: BookDraftItemResult; latestPeriod: string | null }) => {
  if (item.status === 'created') {
    return (
      <div className="notice notice-success" role="status">
        <p className="notice-title">
          已生成书目草稿 {item.slug}（字段取自最新已采快照期 {item.periodKey ?? latestPeriod ?? '—'}）。
        </p>
        <div className="row next-step-row">
          <NavLink className="button button-small" to={`/books/${encodeURIComponent(item.slug)}/edit`}>
            去补齐元数据
          </NavLink>
        </div>
      </div>
    );
  }
  if (item.status === 'skipped') {
    return (
      <div className="notice notice-warn" role="status">
        <p className="notice-title">
          已跳过 {item.slug}（{resultStatusText(item.status)}）
        </p>
        <p>
          {item.code ? `${item.code}：` : ''}
          {item.reason ?? '已有同平台书籍书目或同 slug 书目，不覆盖。'}
        </p>
      </div>
    );
  }
  return (
    <div className="notice notice-error" role="alert">
      <p className="notice-title">
        抓取书目数据失败：{item.slug || `${item.platformId}/${item.platformBookId}`}
      </p>
      <p>
        {item.code ? `${item.code}：` : ''}
        {item.reason ?? '未知错误'}
      </p>
    </div>
  );
};

export const SnapshotView = () => {
  const [filters, setFilters] = useState<RankFilters>({ boardId: null, period: null });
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
        if (!cancelled) setView(data);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) {
          setView(null);
          setError(requestError);
        }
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
  const periods = view?.periods ?? [];
  const latestPeriod = periods.at(-1) ?? null;
  const activePeriod =
    filters.period !== null ? filters.period : (view?.periodKey ?? (view ? previousMonthValue() : ''));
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
    activeBoardId === '' || activePeriod === ''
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
    setFilters({ boardId: value, period: null });
  };

  const handlePeriodChange = (value: string): void => {
    clearCollectNotice();
    setFilters((previous) => ({ ...previous, period: value }));
  };

  const runCollect = async (confirmShrink: boolean): Promise<void> => {
    if (activeBoardId === '' || activePeriod === '') return;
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
      if (!item) throw new Error('接口未返回生成结果');
      setSingleResult(item);
      if (item.status === 'created') setReloadToken((value) => value + 1);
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
        {loading ? <p className="hint-box">正在读取榜单…</p> : null}
        {!loading && error ? (
          <div className="card">
            <ErrorNotice title="读取榜单失败" error={error} />
            <div className="row">
              <button
                type="button"
                className="button"
                onClick={() => setReloadToken((value) => value + 1)}
              >
                重试
              </button>
            </div>
          </div>
        ) : null}
        {!loading && !error && view && !hasSnapshot ? (
          <div className="card">
            <h2 className="card-title">{activePeriod !== '' ? `${activePeriod} 尚无快照` : '尚无快照'}</h2>
            <p className="page-lede">
              {activePeriod !== ''
                ? '当前榜单在该期没有已采集快照；固定采集 top100，采集约 40–55 秒。'
                : '请先选择已结束月份期号，再采集该期榜单。'}
            </p>
            <div className="row">
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  void runCollect(false);
                }}
                disabled={collecting || activeBoardId === '' || activePeriod === ''}
              >
                {collecting ? '采集中，约 40–55 秒…' : '采集该期榜单'}
              </button>
            </div>
          </div>
        ) : null}
        {!loading && !error && view && hasSnapshot && filteredRecords.length === 0 ? (
          <p className="hint-box">{qInput.trim() !== '' ? '该期没有匹配的记录。' : '该期快照没有记录。'}</p>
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
