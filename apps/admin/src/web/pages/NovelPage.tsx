import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Input,
  InputNumber,
  Progress,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
  type TableProps,
  type UploadFile,
} from 'antd';
import type { SplitPolicy } from '@webnovel/schema';
import type {
  AcquisitionMeta,
  DownloadProgress,
  DownloadSourceInfo,
  RawCleanReport,
  SplitCandidate,
  SplitJudgment,
  SplitReportData,
} from '../api.ts';
import {
  ApiError,
  downloadNovel,
  getAcquisition,
  getBook,
  getDownloadProgress,
  getDownloadSources,
  getSplitReport,
  saveExclusions,
  splitNovel,
  uploadRaw,
} from '../api.ts';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { navigate } from '../router.ts';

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
    if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`排除行号含有非法数字：${token}`);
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
    if (parts.length !== 3) throw new Error(`边界格式应为「章号:起始行:结束行」，收到：${line}`);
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
  '1003': '先上传原文或下载整本 TXT，并完成切章后再试。',
  '1004': '校验失败：请检查输入内容或文件格式后重试。',
  '1006': '写入冲突：文件在读取后发生变化，请刷新页面后重试。',
  '1007': '外部数据源不可用：请稍后重试，或改用手工上传 txt。',
};

const errorDetail = (error: ApiError): string | null => {
  if (error.data?.reason) return error.data.reason;
  if (error.data?.message) return error.data.message;
  if (error.data?.issues && error.data.issues.length > 0) {
    const messages = error.data.issues.map((issue) => issue.message).filter((item): item is string => Boolean(item));
    if (messages.length > 0) return messages.join('；');
  }
  return null;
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
    const detail = errorDetail(error);
    return (
      <Alert
        type="error"
        showIcon
        title={`操作失败（${error.code}：${error.message}）`}
        description={
          <div className="stack">
            {mapped ? <span>{mapped}</span> : null}
            {detail && detail !== mapped ? <span>失败原因：{detail}</span> : null}
          </div>
        }
      />
    );
  }
  return <Alert type="error" showIcon title="输入有误" description={error instanceof Error ? error.message : String(error)} />;
};

const SOURCE_LABELS: Record<string, string> = {
  qishuxia: '奇书网（整本 TXT）',
  manual: '手动上传',
  qidian: '起点官方页（旧记录）',
};

const sourceLabel = (source: string, sources: DownloadSourceInfo[]): string =>
  sources.find((item) => item.id === source)?.label ?? SOURCE_LABELS[source] ?? source;

const cleanSummary = (clean: RawCleanReport | null | undefined): string => {
  if (!clean) return '尚无清洗记录';
  const parts = [`删除噪声行 ${clean.counts.droppedLines}`, `规范化标题 ${clean.counts.headingNormalized}`];
  if (clean.counts.inlineRemovedChars > 0) parts.push(`替换行内短串 ${clean.counts.inlineRemovedChars} 字`);
  return parts.join('，');
};

const formatTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', { hour12: false });
};

const ACQUISITION_STATUS_LABELS: Record<string, string> = {
  qualified: '合格',
  unqualified: '不合格',
};

const AcquisitionPanel = ({
  meta,
  error,
  sources,
}: {
  meta: AcquisitionMeta | null;
  error: unknown;
  sources: DownloadSourceInfo[];
}) => {
  if (error) {
    if (isMissingCorpus(error)) {
      return (
        <Alert
          type="info"
          showIcon
          title="尚无本机获取状态"
          description="可在下方上传原始 txt 或下载整本 TXT，完成后点击「重新切章」。"
        />
      );
    }
    return <ErrorNotice title="读取本地获取状态失败" error={error} />;
  }
  if (!meta) return <Alert type="info" showIcon title="正在读取获取状态…" />;
  const sourceFileName = meta.sourceFileName?.trim() ?? '';
  const detailItems = [
    { key: 'source', label: '来源', children: sourceLabel(meta.source, sources) },
    ...(sourceFileName === '' ? [] : [{ key: 'sourceFileName', label: '原始文件名', children: sourceFileName }]),
    {
      key: 'sourceUrl',
      label: '来源页面',
      children: meta.sourceUrl ? (
        <a href={meta.sourceUrl} target="_blank" rel="noreferrer">
          {meta.sourceUrl}
        </a>
      ) : (
        '—'
      ),
    },
    { key: 'clean', label: '清洗结果', children: cleanSummary(meta.clean) },
    { key: 'time', label: '处理时间', children: formatTime(meta.fetchedAt) },
  ];
  return (
    <div className="stack">
      <Space wrap size={8}>
        <Typography.Text strong>样本状态</Typography.Text>
        <Tag color={meta.status === 'qualified' ? 'success' : 'error'}>
          {ACQUISITION_STATUS_LABELS[meta.status] ?? meta.status}
        </Tag>
        <Typography.Text>{meta.reason}</Typography.Text>
      </Space>
      {meta.status === 'unqualified' && meta.reason.startsWith('切章判据未通过') ? (
        <Typography.Text type="secondary">
          下载/导入成功不等于样本合格；章节长度分布等质量判据未通过时，重新下载会得到相同章节，不会改变判据结果。
        </Typography.Text>
      ) : null}
      <Descriptions size="small" column={2} items={detailItems} />
    </div>
  );
};

const JUDGMENT_STATUS: Record<string, { text: string; color: string }> = {
  pass: { text: '通过', color: 'success' },
  fail: { text: '未通过', color: 'error' },
  na: { text: '不适用', color: 'default' },
};

const judgmentColumns: TableProps<SplitJudgment>['columns'] = [
  { title: '判据', dataIndex: 'label', key: 'label' },
  {
    title: '结果',
    dataIndex: 'status',
    key: 'status',
    render: (status: string) => {
      const mapped = JUDGMENT_STATUS[status] ?? { text: status, color: 'default' };
      return <Tag color={mapped.color}>{mapped.text}</Tag>;
    },
  },
  { title: '实际值', dataIndex: 'value', key: 'value' },
  { title: '阈值', dataIndex: 'threshold', key: 'threshold' },
];

const candidateColumns: TableProps<SplitCandidate>['columns'] = [
  { title: '行号', dataIndex: 'lineNo', key: 'lineNo', width: 80 },
  { title: '原始行', dataIndex: 'raw', key: 'raw', ellipsis: true },
  { title: '归一化标题', dataIndex: 'normalized', key: 'normalized', ellipsis: true },
  {
    title: '是否采纳',
    dataIndex: 'accepted',
    key: 'accepted',
    width: 100,
    render: (accepted: boolean) => <Tag color={accepted ? 'success' : 'default'}>{accepted ? '是' : '否'}</Tag>,
  },
];

const ReportPanel = ({ report, reportError }: { report: SplitReportData | null; reportError: unknown }) => {
  if (reportError) {
    if (isMissingCorpus(reportError)) {
      return <Alert type="info" showIcon title="尚无切章报告" description="上传或下载原始文本后点击「重新切章」。" />;
    }
    return <ErrorNotice title="读取切章报告失败" error={reportError} />;
  }
  if (!report) {
    return <Alert type="info" showIcon title="尚无切章报告" description="上传或下载原始文本后点击「重新切章」。" />;
  }
  const judgments: SplitJudgment[] = report.metrics.judgments ?? [];
  const counts = report.metrics.counts ?? {};
  const sample = report.metrics.sample ?? {};
  const chapterStats = report.metrics.chapterStats ?? {};
  const warnings = report.warnings ?? report.metrics.warnings ?? [];
  const visibleCandidates = report.candidates.slice(0, 500);
  return (
    <div className="stack">
      <Space wrap size={8}>
        <Typography.Text strong>样本合格判据</Typography.Text>
        <Tag color={report.sampleQualified ? 'success' : 'error'}>{report.sampleQualified ? '合格' : '不合格'}</Tag>
      </Space>

      {report.failures.length > 0 ? (
        <Alert
          type="error"
          showIcon
          title="切章判据未通过（未写入样本与事实源）"
          description={
            <ul className="list-clean">
              {report.failures.map((failure) => (
                <li key={failure}>{failureText(failure, judgments)}</li>
              ))}
            </ul>
          }
        />
      ) : (
        <Alert type="success" showIcon title="切章判据全部通过" />
      )}

      {warnings.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          title="警告"
          description={
            <ul className="list-clean">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          }
        />
      ) : null}

      <Descriptions
        size="small"
        column={3}
        items={[
          {
            key: 'chapters',
            label: '章数 / 样本章数',
            children: `${valueText(counts.chapters)} / ${valueText(counts.sampleChapters)}`,
          },
          {
            key: 'chars',
            label: '样本字数 / 上限',
            children: `${valueText(sample.charCount)} / ${valueText(sample.maxSampleChars)}`,
          },
          {
            key: 'length',
            label: '章长中位数 / P10 / P90',
            children: `${valueText(chapterStats.median)} / ${valueText(chapterStats.p10)} / ${valueText(chapterStats.p90)}`,
          },
          {
            key: 'anomaly',
            label: '短章 / 超长章',
            children: `${valueText(chapterStats.shortCount)} / ${valueText(chapterStats.overlongCount)}`,
          },
          {
            key: 'duplicate',
            label: '重复标题数',
            children: Array.isArray(chapterStats.duplicateTitles) ? String(chapterStats.duplicateTitles.length) : '—',
          },
        ]}
      />

      {judgments.length > 0 ? (
        <Table<SplitJudgment>
          columns={judgmentColumns}
          dataSource={judgments}
          rowKey="id"
          pagination={false}
          size="small"
        />
      ) : null}

      <Typography.Text strong>候选标题行</Typography.Text>
      <Table<SplitCandidate>
        columns={candidateColumns}
        dataSource={visibleCandidates}
        rowKey={(record) => `${record.lineNo}-${record.raw}`}
        pagination={false}
        size="small"
        scroll={{ x: 720 }}
      />
    </div>
  );
};

const PHASE_PERCENT: Record<string, number> = {
  idle: 0,
  preparing: 10,
  'book-page': 30,
  downloading: 55,
  cleaning: 80,
  writing: 95,
  done: 100,
  failed: 100,
};

export const NovelPage = ({ id }: { id: string }) => {
  const [title, setTitle] = useState<string | null>(null);
  const [pageError, setPageError] = useState<unknown>(null);
  const [meta, setMeta] = useState<AcquisitionMeta | null>(null);
  const [metaError, setMetaError] = useState<unknown>(null);
  const [report, setReport] = useState<SplitReportData | null>(null);
  const [reportError, setReportError] = useState<unknown>(null);
  const [downloadSources, setDownloadSources] = useState<DownloadSourceInfo[]>([]);
  const [downloadSourceId, setDownloadSourceId] = useState('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [nextStep, setNextStep] = useState<'split' | 'annotate' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadFileList, setUploadFileList] = useState<UploadFile[]>([]);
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
    let cancelled = false;
    getDownloadSources()
      .then((result) => {
        if (cancelled) return;
        setDownloadSources(result.sources);
        if (result.sources.length > 0) {
          setDownloadSourceId((previous) => (previous !== '' ? previous : (result.sources[0]?.id ?? '')));
        }
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setActionError(requestError);
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
      const result = (await uploadRaw(id, uploadFile, overwrite)) as { clean?: RawCleanReport | null };
      setUploadFile(null);
      setUploadFileList([]);
      setOverwrite(false);
      return {
        message: `已上传并清洗 ${uploadFile.name}：${cleanSummary(result.clean)}；状态更新为待切章。`,
        nextStep: 'split',
      };
    });
  };

  const handleDownload = async (): Promise<void> => {
    const selectedSource = downloadSourceId !== '' ? downloadSourceId : (downloadSources[0]?.id ?? '');
    const url = downloadUrl.trim();
    if (selectedSource === '') {
      setActionError(new Error('当前没有可用的下载来源'));
      return;
    }
    if (url === '') {
      setActionError(new Error('请填写书籍页 URL'));
      return;
    }
    await runAction('download', async () => {
      const result = await downloadNovel(id, { source: selectedSource, url });
      return {
        message: `下载并清洗完成：${result.reason}（${cleanSummary(result.clean)}）。`,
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

  const selectedSource = downloadSourceId !== '' ? downloadSourceId : (downloadSources[0]?.id ?? '');
  const progress = downloadProgress
    ? {
        percent: PHASE_PERCENT[downloadProgress.phase] ?? 20,
        status: downloadProgress.phase === 'failed' ? ('exception' as const) : ('active' as const),
        message: downloadProgress.message,
      }
    : { percent: 10, status: 'active' as const, message: '正在准备下载…' };

  return (
    <section>
      <BookWorkspaceHeader
        id={id}
        title={title ?? id}
        current="novel"
        lede="在这里上传或下载正文、切章并校对。样本只取开头连续前缀；未通过切章的样本不写入事实源。"
      />

      {pageError ? <ErrorNotice title="读取书目失败" error={pageError} /> : null}
      <ActionErrorNotice error={actionError} />
      {actionMessage ? (
        <Alert
          type="success"
          showIcon
          title={actionMessage}
          description={
            nextStep === 'split' ? (
              <Space>
                <Button size="small" onClick={focusSplitSection}>
                  去切章
                </Button>
              </Space>
            ) : nextStep === 'annotate' ? (
              <Space>
                <Button size="small" onClick={() => navigate(`/novels/${encodeURIComponent(id)}/annotate`)}>
                  去标注工作台
                </Button>
              </Space>
            ) : null
          }
        />
      ) : null}

      <Card title="获取与样本状态">
        <AcquisitionPanel meta={meta} error={metaError} sources={downloadSources} />
      </Card>

      <Row gutter={[16, 16]} id="download-section" align="top">
        <Col xs={24} lg={12}>
        <Card title="上传原始 txt">
          <Typography.Paragraph type="secondary">
            上传本地 txt 后会保存原件并自动清洗，标记为待切章；接受任意文件名，大小不超过 50 MB，不写入事实源。
          </Typography.Paragraph>
          <div className="stack">
            <Upload
              accept=".txt,text/plain"
              maxCount={1}
              fileList={uploadFileList}
              beforeUpload={(file) => {
                setUploadFile(file as File);
                setUploadFileList([{ uid: file.uid, name: file.name }]);
                return false;
              }}
              onChange={({ fileList }) => {
                if (fileList.length > 0) setUploadFileList(fileList);
              }}
              onRemove={() => {
                setUploadFile(null);
                setUploadFileList([]);
                return true;
              }}
            >
              <Button>选择 txt 文件</Button>
            </Upload>
            <Checkbox checked={overwrite} onChange={(event) => setOverwrite(event.target.checked)}>
              覆盖已有文件
            </Checkbox>
            <div>
              <Button type="primary" onClick={() => void handleUpload()} loading={busy === 'upload'} disabled={busy !== null}>
                上传 txt
              </Button>
            </div>
          </div>
        </Card>
        </Col>

        <Col xs={24} lg={12}>
        <Card title={downloadLabel}>
          <Typography.Paragraph type="secondary">
            生成书目草稿后可从非官方来源下载整本 TXT；当前来源由来源注册表提供，下载后自动清洗。
          </Typography.Paragraph>
          <div className="stack">
            <div className="stack">
              <Typography.Text>来源</Typography.Text>
              {downloadSources.length > 1 ? (
                <Select
                  value={selectedSource}
                  onChange={(value) => setDownloadSourceId(value)}
                  options={downloadSources.map((source) => ({ value: source.id, label: source.label }))}
                />
              ) : (
                <Typography.Text>{downloadSources[0]?.label ?? '尚无可用下载来源'}</Typography.Text>
              )}
            </div>
            <div className="stack">
              <Typography.Text>书籍页 URL（必填）</Typography.Text>
              <Input
                value={downloadUrl}
                onChange={(event) => setDownloadUrl(event.target.value)}
                placeholder="https://www.qishuxia.com/book/..."
              />
              <Typography.Text type="secondary">例如 https://www.qishuxia.com/book/181483/</Typography.Text>
            </div>
            <Alert
              type="info"
              showIcon
              title="说明"
              description="起点官方页只读元数据，不抓取章节正文；整本 TXT 只保存在本机（不入库、不进静态产物），不提供绕过登录或付费墙的抓取；样本只取开头连续前缀。"
            />
            <div>
              <Button
                type="primary"
                onClick={() => void handleDownload()}
                loading={busy === 'download'}
                disabled={busy !== null || selectedSource === '' || downloadUrl.trim() === ''}
              >
                {downloadLabel}
              </Button>
            </div>
            {busy === 'download' ? (
              <div className="download-progress" role="status" aria-live="polite">
                <Space wrap size={8}>
                  <span>{progress.message}</span>
                </Space>
                <Progress percent={progress.percent} status={progress.status} showInfo={false} />
                <Typography.Text type="secondary">
                  单次只处理这一本书，经真实无头浏览器下载并清洗完成后才写入本地文件。
                </Typography.Text>
              </div>
            ) : null}
          </div>
        </Card>
        </Col>
      </Row>

      <div id="split-section" tabIndex={-1}>
        <Card
          title="切章与报告"
          extra={
            <Space wrap size={8}>
              <Typography.Text>丢弃前 N 行</Typography.Text>
              <InputNumber
                min={0}
                precision={0}
                aria-label="丢弃前 N 行"
                value={dropLeadingLines === '' ? null : Number(dropLeadingLines)}
                onChange={(value) => setDropLeadingLines(value === null || value === undefined ? '' : String(value))}
              />
              <Button type="primary" onClick={() => void handleSplit()} loading={busy === 'split'} disabled={busy !== null}>
                重新切章
              </Button>
            </Space>
          }
        >
          <Typography.Paragraph type="secondary">
            切章按规则切分并生成报告；判据未通过时不写入样本与事实源，下方列出未通过项。
          </Typography.Paragraph>
          <ReportPanel report={report} reportError={reportError} />
        </Card>
      </div>

      <Card title="人工排除清单">
        <Typography.Paragraph type="secondary">
          保存后由下一次「重新切章」生效；不提供手工合并或拆分章节。
        </Typography.Paragraph>
        <div className="stack">
          <div className="stack">
            <Typography.Text>永不作为标题的行号（逗号或空格分隔）</Typography.Text>
            <Input
              value={excludedLinesInput}
              onChange={(event) => setExcludedLinesInput(event.target.value)}
              placeholder="例如 12, 45"
            />
          </div>
          <div className="stack">
            <Typography.Text>手动边界（每行：章号:起始行:结束行）</Typography.Text>
            <Input.TextArea
              value={boundariesInput}
              onChange={(event) => setBoundariesInput(event.target.value)}
              placeholder="1:10:80"
              autoSize={{ minRows: 2, maxRows: 6 }}
            />
          </div>
          <div>
            <Button onClick={() => void handleSaveExclusions()} loading={busy === 'exclusions'} disabled={busy !== null}>
              保存排除清单
            </Button>
          </div>
        </div>
      </Card>
    </section>
  );
};
