import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Table, Tag, Typography, type TableProps } from 'antd';
import type { CheckData, CheckItem, CheckSection } from '../api.ts';
import { getCheck } from '../api.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { BooleanBadge } from '../components/StatusBadge.tsx';

const SECTION_LABELS: Array<{ key: keyof CheckData; label: string; note: string }> = [
  { key: 'schema', label: '文件结构', note: '文件结构、字段类型与未识别字段' },
  { key: 'references', label: '引用完整性', note: '书目、维度、范式与情节的相互引用' },
  { key: 'quotes', label: '引文上限', note: '单条 ≤100 字、单本累计 ≤3000 字且 ≤正文 3%' },
  { key: 'fingerprints', label: '指纹完备', note: '章号、内容指纹、字数与累计字数核对' },
  { key: 'coordinates', label: '坐标复核', note: '文件偏移与累计坐标（本机语料）' },
  { key: 'sampleStatus', label: '样本与获取状态', note: '本机获取状态与 30 章或 ≥100000 字判据' },
  { key: 'corpus', label: '语料缺失', note: '事实源存在但本机缺少切章产物' },
];

const SEVERITY_LABELS: Record<string, { text: string; color: string }> = {
  error: { text: '错误', color: 'error' },
  warn: { text: '警告', color: 'warning' },
  warning: { text: '警告', color: 'warning' },
};

const readableMessage = (message: string): string => {
  let text = message
    .replace(/缺少本地获取状态（sampleStatus=missing）/gu, '本机尚无获取状态')
    .replace(/sampleStatus=unqualified/gu, '获取状态不合格')
    .replace(/sampleStatus=missing/gu, '缺少获取状态')
    .replace(/sampleStatus=qualified/gu, '获取状态合格')
    .replace(/（novelSource\/chapters）/gu, '');
  if (/EPERM|Permission denied|collect-profile/i.test(text)) {
    return text.replace(/(?:下载|获取)失败：.*$/u, '获取失败，请重试获取正文或上传原文。');
  }
  text = text
    .replace(/\\\\\?\\[^\s'"]+/gu, '本机临时目录')
    .replace(/[A-Za-z]:\\[^\s，。；）'"]+/gu, '本机文件');
  return text;
};

const readablePath = (path: string): string => {
  const normalized = path.replace(/\\/gu, '/');
  for (const marker of ['/data/', '/packages/', '/apps/', '/scripts/', '/.data/']) {
    const index = normalized.indexOf(marker);
    if (index >= 0) return normalized.slice(index + 1);
  }
  return normalized;
};

const columns: TableProps<CheckItem>['columns'] = [
  {
    title: '级别',
    dataIndex: 'severity',
    key: 'severity',
    width: 90,
    render: (_, item) => {
      const meta = SEVERITY_LABELS[item.severity] ?? { text: item.severity, color: 'default' };
      return <Tag color={meta.color}>{meta.text}</Tag>;
    },
  },
  {
    title: '位置',
    dataIndex: 'path',
    key: 'path',
    width: 320,
    render: (_, item) => <span className="cell-wrap mono">{readablePath(item.path)}</span>,
  },
  {
    title: '说明',
    dataIndex: 'message',
    key: 'message',
    render: (_, item) => <span className="cell-wide">{readableMessage(item.message)}</span>,
  },
];

const SectionCard = ({ section, label, note }: { section: CheckSection; label: string; note: string }) => (
  <Card
    title={
      <div className="row-between">
        <Typography.Text strong>{label}</Typography.Text>
        <BooleanBadge ok={section.ok} />
      </div>
    }
  >
    <p className="small muted section-note">{note}</p>
    {section.items.length === 0 ? (
      <Alert type="success" showIcon title="本项未发现问题。" />
    ) : (
      <Table<CheckItem>
        rowKey={(item) => `${item.severity}-${item.path}-${item.message}`}
        columns={columns}
        dataSource={section.items}
        pagination={false}
        size="small"
        scroll={{ x: 820 }}
      />
    )}
  </Card>
);

export const CheckPage = () => {
  const [data, setData] = useState<CheckData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getCheck()
      .then((result) => setData(result))
      .catch((requestError: unknown) => {
        setData(null);
        setError(requestError);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">数据体检</h1>
        <p className="page-lede">展示事实源与本地语料的检查结果；依赖本机语料的检查在语料缺失时给出提示。</p>
      </header>
      <div className="row section-actions">
        <Button type="primary" onClick={load} loading={loading}>
          重新检查
        </Button>
      </div>
      {error ? <ErrorNotice title="体检失败" error={error} /> : null}
      {data
        ? SECTION_LABELS.map((item) => (
            <SectionCard key={item.key} section={data[item.key]} label={item.label} note={item.note} />
          ))
        : null}
    </section>
  );
};
