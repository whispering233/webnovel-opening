import { useCallback, useEffect, useState } from 'react';
import type { SplitPolicy } from '@webnovel/schema';
import type { AcquisitionMeta, DownloadProgress, SplitJudgment, SplitReportData } from '../api.ts';
import { ApiError, downloadNovel, getAcquisition, getBook, getDownloadProgress, getSplitReport, saveExclusions, splitNovel, uploadRaw } from '../api.ts';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { NavLink } from '../components/NavLink.tsx';
import { BooleanBadge, StatusBadge } from '../components/StatusBadge.tsx';

const valueText = (value: unknown): string => {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
};

const parseLineNumbers = (input: string): number[] => {
  const tokens = input
    .split(/[\s,，]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  const numbers: number[] = [];
  for (const token of tokens) {
    const parsed = Number(token);
    if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`excludedLines 含非法行号：${token}`);
    numbers.push(parsed);
  }
  return numbers;
};

const parseBoundaries = (input: string): Array<{ index: number; startLine: number; endLine: number }> => {
  const lines = input
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.map((line) => {
    const parts = line.split(':').map((part) => part.trim());
    if (parts.length !== 3) throw new Error(`边界格式应为 index:startLine:endLine，收到：${line}`);
    const index = Number(parts[0]);
    const startLine = Number(parts[1]);
    const endLine = Number(parts[2]);
    if (!Number.isInteger(index) || index <= 0 || !Number.isInteger(startLine) || startLine < 0 || !Number.isInteger(endLine) || endLine < 0) {
      throw new Error(`边界数值不合法：${line}`);
    }
    return { index, startLine, endLine };
  });
};

const policyToInputs = (policy: SplitPolicy | undefined): { lines: string; boundaries: string } => ({
  lines: policy ? policy.excludedLines.join(', ') : '',
  boundaries: policy ? policy.manualBoundaries.map((item) => `${item.index}:${item.startLine}:${item.endLine}`).join('\n') : '',
});

const isMissingCorpus = (error: unknown): boolean => error instanceof ApiError && error.code === '1003';

const failureText = (failure: string, judgments: SplitJudgment[]): string => {
  const id = failure.split(':', 1)[0] ?? '';
  const judgment = judgments.find((item) => item.id === id && item.status === 'fail');
  return judgment ? `${judgment.label}：${judgment.value}（要求 ${judgment.threshold}）` : failure;
};

const ACTION_ERROR_MESSAGES: Record<string, string> = {
  '1003': '先上传原文或抓取免费章节，并完成切章后再试。',
  '1004': '校验失败：请检查输入内容或文件格式后重试。',
  '1006': '写入冲突：文件在读取后发生变化，请刷新页面后重试。',
  '1007': '外部数据源不可用：请稍后重试，或改用手工上传 txt。',
};

const ActionErrorNotice = ({ error }: { error: unknown }) => {
  if (!error) return null;
  if (error instanceof ApiError) {
    const retry = error.data?.retryAfterSeconds;
    const mapped =
      error.code === '1008'
        ? retry !== undefined
          ? `限流或额度受限：请等待 ${retry} 秒后重试。`
          : '限流或额度受限：请稍后重试。'
        : ACTION_ERROR_MESSAGES[error.code];
    const reason = typeof error.data?.reason === 'string' && error.data.reason.trim() !== '' ? error.data.reason.trim() : null;
    return (
      <div className="notice notice-error" role="alert">
        <p className="notice-title">
          操作失败（{error.code}：{error.message}）
        </p>
        {mapped ? <p>{mapped}</p> : null}
        {reason ? <p>失败原因：{reason}</p> : null}
      </div>
    );
  }
  return (
    <div className="notice notice-error" role="alert">
      <p className="notice-title">输入有误</p>
      <p>{error instanceof Error ? error.message : String(error)}</p>
    </div>
  );
};

const AcquisitionPanel = ({ meta, error }: { meta: AcquisitionMeta | null; error: unknown }) => {
  if (error) {
    if (isMissingCorpus(error)) {
      return (
        <div className="hint-box stack">
          <p>尚无本机获取状态。</p>
          <p>可在下方上传原始 txt 或下载整本 TXT，完成后点击「重新切章」。</p>
        </div>
      );
    }
    return <ErrorNotice title="读取本地获取状态失败" error={error} />;
  }
  if (!meta) return <p className="hint-box">正在读取获取状态…</p>;
  return (
    <div className="stack">
      <div className="row-between">
        <div className="row">
          <span className="label-text">样本状态</span>
          <StatusBadge status={meta.status} />
          <span className="small">{meta.reason}</span>
        </div>
      </div>
      {meta.status === 'unqualified' && meta.reason.startsWith('切章判据未通过') ? (
        <p className="small muted">下载/导入成功不等于样本合格；章节长度分布等质量判据未通过时，重新下载会得到相同章节，不会改变判据结果。</p>
      ) : null}
      <dl className="kv-grid">
        <div className="kv-item">
          <dt>来源</dt>
          <dd>{meta.source}</dd>
        </div>
        {meta.clean ? (
          <>
            <div className="kv-item">
              <dt>清洗</dt>
              <dd>删除噪声行 {meta.clean.counts.droppedLines}，规范化标题 {meta.clean.counts.headingNormalized}</dd>
            </div>
            <div className="kv-item">
              <dt>处理时间</dt>
              <dd>{meta.fetchedAt}</dd>
            </div>
          </>
        ) : null}
      </dl>
      <div>
        <h3 className="card-title">尝试记录</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>动作</th>
                <th>来源</th>
                <th>结果</th>
                <th>状态</th>
                <th>原因</th>
              </tr>
            </thead>
            <tbody>
              {meta.attempts.map((attempt, index) => (
                <tr key={`${attempt.at}-${index}`}>
                  <td className="mono">{attempt.at}</td>
                  <td>{attempt.action}</td>
                  <td>{attempt.source}</td>
                  <td>
                    <span className={`badge ${attempt.outcome === 'success' ? 'badge-ok' : 'badge-fail'}`}>{attempt.outcome}</span>
                  </td>
                  <td>{attempt.status}</td>
                  <td className="cell-wide">{attempt.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const ReportPanel = ({ report, reportError }: { report: SplitReportData | null; reportError: unknown }) => {
  if (reportError) {
    if (isMissingCorpus(reportError)) return <p className="hint-box">尚无切章报告。上传或抓取原始文本后点击「重新切章」。</p>;
    return <ErrorNotice title="读取切章报告失败" error={reportError} />;
  }
  if (!report) return <p className="hint-box">尚无切章报告。上传或抓取原始文本后点击「重新切章」。</p>;
  const judgments: SplitJudgment[] = report.metrics.judgments ?? [];
  const counts = report.metrics.counts ?? {};
  const sample = report.metrics.sample ?? {};
  const chapterStats = report.metrics.chapterStats ?? {};
  const policy = report.policy ?? report.metrics.policy;
  const visibleCandidates = report.candidates.slice(0, 500);
  return (
    <div className="stack">
      <div className="row-between">
        <div className="row">
          <span className="label-text">样本合格判据</span>
          <BooleanBadge ok={report.sampleQualified} okLabel="合格" failLabel="不合格" />
          <span className="small muted">规则版本：{report.ruleVersion}</span>
        </div>
        <span className="small muted">
          候选 {report.candidates.length} 条，展示前 {visibleCandidates.length} 条
        </span>
      </div>

      {report.failures.length > 0 ? (
        <div className="notice notice-error" role="alert">
          <p className="notice-title">切章判据失败（未写入样本与切章事实字段）</p>
          <ul>
            {report.failures.map((failure) => (
              <li key={failure}>{failureText(failure, judgments)}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="notice notice-success">
          <p className="notice-title">切章判据全部通过</p>
        </div>
      )}

      {report.warnings && report.warnings.length > 0 ? (
        <div className="notice notice-warn">
          <p className="notice-title">警告</p>
          <ul>
            {report.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <dl className="kv-grid">
        <div className="kv-item">
          <dt>总章数 / 样本章数</dt>
          <dd>
            {valueText(counts.chapters)} / {valueText(counts.sampleChapters)}
          </dd>
        </div>
        <div className="kv-item">
          <dt>原始行 / 丢弃行</dt>
          <dd>
            {valueText(counts.rawLines)} / {valueText(counts.droppedLines)}
          </dd>
        </div>
        <div className="kv-item">
          <dt>样本字数 / 硬上限</dt>
          <dd>
            {valueText(sample.charCount)} / {valueText(sample.maxSampleChars)}
          </dd>
        </div>
        <div className="kv-item">
          <dt>章长中位数 / P10 / P90</dt>
          <dd>
            {valueText(chapterStats.median)} / {valueText(chapterStats.p10)} / {valueText(chapterStats.p90)}
          </dd>
        </div>
        <div className="kv-item">
          <dt>短章 / 超长章</dt>
          <dd>
            {valueText(chapterStats.shortCount)} / {valueText(chapterStats.overlongCount)}
          </dd>
        </div>
        <div className="kv-item">
          <dt>重复标题数</dt>
          <dd>{Array.isArray(chapterStats.duplicateTitles) ? chapterStats.duplicateTitles.length : '—'}</dd>
        </div>
        <div className="kv-item">
          <dt>排除行 / 手动边界</dt>
          <dd>
            {policy ? `${policy.excludedLines.length > 0 ? policy.excludedLines.join(', ') : '无'} / ${policy.manualBoundaries.length}` : '—'}
          </dd>
        </div>
        <div className="kv-item">
          <dt>丢弃前 N 行</dt>
          <dd>{policy ? policy.dropLeadingLines : '—'}</dd>
        </div>
      </dl>

      {judgments.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>判据</th>
                <th>结果</th>
                <th>值</th>
                <th>阈值</th>
              </tr>
            </thead>
            <tbody>
              {judgments.map((judgment) => (
                <tr key={judgment.id}>
                  <td>{judgment.label}</td>
                  <td>
                    <span className={`badge ${judgment.status === 'pass' ? 'badge-ok' : judgment.status === 'fail' ? 'badge-fail' : 'badge-missing'}`}>
                      {judgment.status}
                    </span>
                  </td>
                  <td>{judgment.value}</td>
                  <td>{judgment.threshold}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div>
        <h3 className="card-title">候选标题行</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>行号</th>
                <th>原始行</th>
                <th>归一化标题</th>
                <th>置信度</th>
                <th>理由码</th>
                <th>采纳</th>
              </tr>
            </thead>
            <tbody>
              {visibleCandidates.map((candidate) => (
                <tr key={`${candidate.lineNo}-${candidate.raw}`}>
                  <td>{candidate.lineNo}</td>
                  <td className="cell-wide mono">{candidate.raw}</td>
                  <td className="cell-wide">{candidate.normalized}</td>
                  <td>{candidate.confidence}</td>
                  <td>{candidate.reasonCode}</td>
                  <td>
                    <span className={`badge ${candidate.accepted ? 'badge-ok' : 'badge-missing'}`}>{candidate.accepted ? '是' : '否'}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const NovelPage = ({ id }: { id: string }) => {
  const [title, setTitle] = useState<string | null>(null);
  const [pageError, setPageError] = useState<unknown>(null);
  const [meta, setMeta] = useState<AcquisitionMeta | null>(null);
  const [metaError, setMetaError] = useState<unknown>(null);
  const [report, setReport] = useState<SplitReportData | null>(null);
  const [reportError, setReportError] = useState<unknown>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [nextStep, setNextStep] = useState<'split' | 'annotate' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState('');
  const [dropLeadingLines, setDropLeadingLines] = useState('');
  const [excludedLinesInput, setExcludedLinesInput] = useState('');
  const [boundariesInput, setBoundariesInput] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setPageError(null);
    setMetaError(null);
    setReportError(null);
    const [bookResult, metaResult, reportResult] = await Promise.allSettled([
      getBook(id),
      getAcquisition(id),
      getSplitReport(id),
    ]);
    if (bookResult.status === 'fulfilled') {
      setTitle(bookResult.value.book.book.title);
    } else {
      setTitle(null);
      setPageError(bookResult.reason);
    }
    if (metaResult.status === 'fulfilled') setMeta(metaResult.value);
    else {
      setMeta(null);
      setMetaError(metaResult.reason);
    }
    if (reportResult.status === 'fulfilled') {
      setReport(reportResult.value);
      const inputs = policyToInputs(reportResult.value.policy ?? reportResult.value.metrics.policy);
      setExcludedLinesInput(inputs.lines);
      setBoundariesInput(inputs.boundaries);
    } else {
      setReport(null);
      setReportError(reportResult.reason);
    }
  }, [id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (busy !== 'download') return;
    let cancelled = false;
    setDownloadProgress(null);
    const tick = async (): Promise<void> => {
      try {
        const progress = await getDownloadProgress(id);
        if (!cancelled) setDownloadProgress(progress);
      } catch {
        return;
      }
    };
    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, 400);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [busy, id]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('focus') === 'download') {
      document.getElementById('download-section')?.scrollIntoView({ block: 'start' });
    }
  }, []);

  const runAction = async (
    name: string,
    action: () => Promise<{ message: string; nextStep: 'split' | 'annotate' | null }>,
  ): Promise<void> => {
    setBusy(name);
    setActionError(null);
    setActionMessage(null);
    setNextStep(null);
    try {
      const result = await action();
      setActionMessage(result.message);
      setNextStep(result.nextStep);
      await refresh();
    } catch (requestError: unknown) {
      setActionError(requestError);
    } finally {
      setBusy(null);
    }
  };

  const handleUpload = async (): Promise<void> => {
    if (!uploadFile) {
      setActionError(new Error('请选择本地 txt 文件'));
      return;
    }
    await runAction('upload', async () => {
      await uploadRaw(id, uploadFile, overwrite);
      setUploadFile(null);
      return { message: `已上传 ${uploadFile.name}；状态更新为待切章（unqualified）。`, nextStep: 'split' };
    });
  };

  const handleDownload = async (): Promise<void> => {
    const url = downloadUrl.trim();
    if (url === '') {
      setActionMessage(null);
      setNextStep(null);
      setActionError(new Error('请填写 qishuxia 书籍页 URL'));
      return;
    }
    await runAction('download', async () => {
      const result = await downloadNovel(id, { source: 'qishuxia', url });
      const clean = result.clean;
      const summary = clean ? `（清洗：删除噪声行 ${clean.counts.droppedLines}，规范化标题 ${clean.counts.headingNormalized}）` : '';
      return {
        message: `下载完成：${result.reason}${summary}。`,
        nextStep: 'split',
      };
    });
  };

  const handleSplit = async (): Promise<void> => {
    const dropText = dropLeadingLines.trim();
    let dropValue: number | undefined;
    if (dropText !== '') {
      const parsed = Number(dropText);
      if (!Number.isInteger(parsed) || parsed < 0) {
        setActionError(new Error('丢弃前 N 行必须是非负整数'));
        return;
      }
      dropValue = parsed;
    }
    await runAction('split', async () => {
      const result = await splitNovel(id, dropValue === undefined ? {} : { dropLeadingLines: dropValue });
      if (result.meta) setMeta(result.meta);
      setReport(result);
      setReportError(null);
      if (result.failures.length > 0) {
        return { message: `切章未通过：${result.failures.length} 项判据失败（未写入样本与事实源）。`, nextStep: null };
      }
      return result.sampleQualified
        ? { message: '切章通过：样本合格并已写入事实源。', nextStep: 'annotate' }
        : { message: '切章完成：样本未达合格判据。', nextStep: null };
    });
  };

  const downloadLabel = meta !== null ? '重新下载整本 TXT' : '下载整本 TXT';
  const focusSplitSection = (): void => {
    const section = document.getElementById('split-section');
    if (!section) return;
    section.scrollIntoView({ block: 'start' });
    section.focus({ preventScroll: true });
  };

  const handleSaveExclusions = async (): Promise<void> => {
    setBusy('exclusions');
    setActionError(null);
    setActionMessage(null);
    try {
      const excludedLines = parseLineNumbers(excludedLinesInput);
      const manualBoundaries = parseBoundaries(boundariesInput);
      await saveExclusions(id, { excludedLines, manualBoundaries });
      setActionMessage('排除清单已保存；点击「重新切章」后生效并刷新报告。');
    } catch (requestError: unknown) {
      setActionError(requestError);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section>
      <BookWorkspaceHeader
        id={id}
        title={title ?? id}
        current="novel"
        lede={
          <>
            只获取免费正文章；公告/感言等非正文不进入 raw、不占样本名额。下载失败或未合格样本不写 <code>novelSource</code>/<code>chapters</code>。
          </>
        }
      />

      {pageError ? <ErrorNotice title="读取书目失败" error={pageError} /> : null}
      <ActionErrorNotice error={actionError} />
      {actionMessage ? (
        <div className="notice notice-success" role="status">
          <p className="notice-title">{actionMessage}</p>
          {nextStep === 'split' ? (
            <div className="row next-step-row">
              <button type="button" className="button button-small" onClick={focusSplitSection}>
                去切章
              </button>
            </div>
          ) : null}
          {nextStep === 'annotate' ? (
            <div className="row next-step-row">
              <NavLink className="button button-small" to={`/novels/${encodeURIComponent(id)}/annotate`}>
                去标注工作台
              </NavLink>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="card">
        <h2 className="card-title">获取与样本状态</h2>
        <AcquisitionPanel meta={meta} error={metaError} />
      </div>

      <div className="split-grid" id="download-section">
        <div className="card">
          <h2 className="card-title">上传原始 txt</h2>
          <p className="small muted">写入 data/raw-novel/{'{id}'}.txt 与本地 meta，只标记待切章，不写事实源。</p>
          <div className="stack">
            <label className="field">
              <span className="label-text">本地 txt 文件（任意文件名）</span>
              <input
                type="file"
                accept=".txt,text/plain"
                onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <label className="row small">
              <input type="checkbox" checked={overwrite} onChange={(event) => setOverwrite(event.target.checked)} />
              <span>覆盖已有文件</span>
            </label>
            <div className="row">
              <button type="button" className="button button-primary" onClick={() => void handleUpload()} disabled={busy !== null}>
                {busy === 'upload' ? '上传中…' : '上传 txt'}
              </button>
            </div>
          </div>
        </div>

        <div className="card">
          <h2 className="card-title">{downloadLabel}</h2>
          <p className="small muted">来源：qishuxia（整本 TXT）。经真实无头浏览器识别书页下载链接并下载，随后自动清洗；样本只取开头连续前缀。</p>
          <div className="stack">
            <label className="field">
              <span className="label-text">书籍页 URL（必填）</span>
              <input value={downloadUrl} onChange={(event) => setDownloadUrl(event.target.value)} placeholder="https://www.qishuxia.com/book/..." />
              <span className="small muted">奇书网书籍页地址，例如 https://www.qishuxia.com/book/181483/</span>
            </label>
            <div className="notice notice-info">
              <p className="notice-title">说明</p>
              <p>起点官方页只读元数据，不抓取章节正文；整本 TXT 只存本机 data/raw-novel（不入库、不进静态产物），不提供绕过登录/付费墙的抓取。</p>
            </div>
            <div className="row">
              <button
                type="button"
                className="button button-primary"
                onClick={() => void handleDownload()}
                disabled={busy !== null}
              >
                {busy === 'download' ? '下载中…' : downloadLabel}
              </button>
            </div>
            {busy === 'download' ? (
              <div className="download-progress" role="status" aria-live="polite">
                <div className="row-between">
                  <span>{downloadProgress?.message ?? '正在准备下载…'}</span>
                </div>
                <progress className="download-progress-bar" aria-label="下载进度" />
                <p className="small muted">单次只处理这一本书，经真实无头浏览器同步下载并清洗完成后才写入本地文件。</p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="card" id="split-section" tabIndex={-1}>
        <div className="row-between">
          <h2 className="card-title">切章与报告</h2>
          <div className="row">
            <label className="row small">
              <span className="label-text">丢弃前 N 行</span>
              <input
                type="number"
                min={0}
                value={dropLeadingLines}
                onChange={(event) => setDropLeadingLines(event.target.value)}
                placeholder="0"
              />
            </label>
            <button type="button" className="button button-primary" onClick={() => void handleSplit()} disabled={busy !== null}>
              {busy === 'split' ? '切章中…' : '重新切章'}
            </button>
          </div>
        </div>
        <p className="small muted">切章只出规则与报告；判据失败时保留旧样本与事实字段，并在下方列出 failures。</p>
        <ReportPanel report={report} reportError={reportError} />
      </div>

      <div className="card">
        <h2 className="card-title">人工排除清单</h2>
        <p className="small muted">保存后由下一次「重新切章」生效；不提供手工合并/拆分章节。</p>
        <div className="form-grid">
          <label className="field">
            <span className="label-text">excludedLines（永不作为标题的行号，逗号/空格分隔）</span>
            <input value={excludedLinesInput} onChange={(event) => setExcludedLinesInput(event.target.value)} placeholder="例如 12, 45" />
          </label>
          <label className="field field-full">
            <span className="label-text">manualBoundaries（每行 index:startLine:endLine）</span>
            <textarea value={boundariesInput} onChange={(event) => setBoundariesInput(event.target.value)} placeholder="1:10:80" />
          </label>
        </div>
        <div className="row">
          <button type="button" className="button" onClick={() => void handleSaveExclusions()} disabled={busy !== null}>
            {busy === 'exclusions' ? '保存中…' : '保存排除清单'}
          </button>
        </div>
      </div>
    </section>
  );
};
