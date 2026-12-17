import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Descriptions, Form, Input, InputNumber, Row, Select, Space } from 'antd';
import type { BookFile } from '@webnovel/schema';
import { enrichBookMeta, getBook, saveBook } from '../api.ts';
import { BookWorkspaceHeader } from '../components/BookWorkspaceHeader.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { LinkButton } from '../components/NavLink.tsx';
import { formatBusinessTime, platformLabel } from '../components/StatusBadge.tsx';

type BookMetaPatch = Partial<BookFile['book']>;

const BOOK_STATUS_OPTIONS = [
  { value: 'serializing', label: '连载中' },
  { value: 'completed', label: '已完结' },
  { value: 'unknown', label: '未知' },
];

const GENDER_CHANNEL_OPTIONS = [
  { value: 'male', label: '男频' },
  { value: 'female', label: '女频' },
  { value: 'unknown', label: '未知' },
];

const TIER_OPTIONS = [
  { value: 'head', label: '头部' },
  { value: 'waist', label: '腰部' },
  { value: 'tail', label: '尾部' },
  { value: 'untiered', label: '未分层' },
];

const splitLines = (value: string): string[] =>
  value
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

const splitComma = (value: string): string[] =>
  value
    .split(/[,，]/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

export const BookEditPage = ({ id }: { id: string }) => {
  const [book, setBook] = useState<BookFile | null>(null);
  const [mtimeMs, setMtimeMs] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichMessage, setEnrichMessage] = useState<string | null>(null);
  const [enrichError, setEnrichError] = useState<unknown>(null);
  const [enrichWarnings, setEnrichWarnings] = useState<string[]>([]);
  const [altTitlesText, setAltTitlesText] = useState('');
  const [includedReasonText, setIncludedReasonText] = useState('');

  const applyFresh = (fresh: BookFile, freshMtime: string | null): void => {
    setBook(fresh);
    setMtimeMs(freshMtime);
    setAltTitlesText(fresh.book.altTitles.join('\n'));
    setIncludedReasonText(fresh.book.includedReason.join('\n'));
  };

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setBook(null);
    getBook(id)
      .then((result) => {
        if (cancelled) return;
        applyFresh(result.book, result.mtimeMs);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) setLoadError(requestError);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const patchMeta = (patch: BookMetaPatch): void => {
    setBook((previous) => (previous ? { ...previous, book: { ...previous.book, ...patch } } : previous));
  };

  const handleSave = async (): Promise<void> => {
    if (!book) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const result = await saveBook(id, book, mtimeMs);
      setMessage(`已保存（书目更新时间：${formatBusinessTime(result.updatedAt)}）。`);
      const fresh = await getBook(id);
      applyFresh(fresh.book, fresh.mtimeMs);
    } catch (requestError: unknown) {
      setError(requestError);
    } finally {
      setSaving(false);
    }
  };

  const handleEnrich = async (): Promise<void> => {
    if (!book) return;
    setEnriching(true);
    setEnrichError(null);
    setEnrichMessage(null);
    setEnrichWarnings([]);
    try {
      const result = await enrichBookMeta(id);
      setEnrichMessage(result.changed ? '已补齐书目元数据。' : '书目元数据无变化。');
      setEnrichWarnings(result.warnings);
      const fresh = await getBook(id);
      applyFresh(fresh.book, fresh.mtimeMs);
    } catch (requestError: unknown) {
      setEnrichError(requestError);
    } finally {
      setEnriching(false);
    }
  };

  const hasEnrichedMeta = book !== null && book.book.sourceKind === 'api';
  const nextStep = (
    <LinkButton to={`/novels/${encodeURIComponent(id)}`}>去正文获取与切章</LinkButton>
  );

  return (
    <section>
      <BookWorkspaceHeader
        id={id}
        title={book ? book.book.title : id}
        current="meta"
        lede="编辑书目基础信息；保存后可在「正文获取与切章」「标注工作台」继续处理，也可以补齐外部元数据。"
      />

      {book?.book.sourceUrl ? (
        <Alert
          className="section-alert"
          type="info"
          showIcon
          title="来源链接"
          description={
            <a href={book.book.sourceUrl} target="_blank" rel="noreferrer">
              {book.book.sourceUrl}
            </a>
          }
        />
      ) : null}

      {loadError ? <ErrorNotice title="读取书目失败" error={loadError} /> : null}
      {error ? <ErrorNotice title="保存失败" error={error} /> : null}
      {enrichError ? <ErrorNotice title="补齐元数据失败" error={enrichError} /> : null}
      {enrichMessage ? (
        <Alert
          className="section-alert"
          type="success"
          showIcon
          title={enrichMessage}
          description={
            enrichWarnings.length > 0 ? (
              <ul className="list-clean">
                {enrichWarnings.map((warning, index) => (
                  <li key={`${index}-${warning}`}>{warning}</li>
                ))}
              </ul>
            ) : undefined
          }
          action={nextStep}
        />
      ) : null}
      {message ? (
        <Alert className="section-alert" type="success" showIcon title={message} action={nextStep} />
      ) : null}

      {book ? (
        <Card className="form-card" title="基础信息">
          <Form layout="vertical" requiredMark={false}>
            <Row gutter={[16, 0]}>
              <Col span={8}>
                <Form.Item label="书名">
                  <Input
                    value={book.book.title}
                    onChange={(event) => patchMeta({ title: event.target.value })}
                  />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item label="平台">
                  <Input value={platformLabel(book.book.platformId)} readOnly />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item label="平台书号">
                  <Input value={book.book.platformBookId} readOnly />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item label="标识 ID">
                  <Input className="mono" value={book.book.id} readOnly />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={[16, 0]}>
              <Col span={6}>
                <Form.Item label="连载状态">
                  <Select
                    value={book.book.status}
                    onChange={(value) => patchMeta({ status: value as BookFile['book']['status'] })}
                    options={BOOK_STATUS_OPTIONS}
                  />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="频道">
                  <Select
                    value={book.book.genderChannel}
                    onChange={(value) => patchMeta({ genderChannel: value as BookFile['book']['genderChannel'] })}
                    options={GENDER_CHANNEL_OPTIONS}
                  />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="重要性分层">
                  <Select
                    value={book.book.importanceTier}
                    onChange={(value) => patchMeta({ importanceTier: value as BookFile['book']['importanceTier'] })}
                    options={TIER_OPTIONS}
                  />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="开书年份">
                  <InputNumber
                    min={1900}
                    max={2100}
                    value={book.book.publishStartYear}
                    onChange={(value) => patchMeta({ publishStartYear: value ?? null })}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={[16, 0]}>
              <Col span={6}>
                <Form.Item label="全书字数">
                  <InputNumber
                    min={0}
                    value={book.book.wordCount}
                    onChange={(value) => patchMeta({ wordCount: value ?? null })}
                  />
                </Form.Item>
              </Col>
              <Col span={9}>
                <Form.Item label="分类（逗号分隔）">
                  <Input
                    value={book.book.platformCategory.join('，')}
                    onChange={(event) => patchMeta({ platformCategory: splitComma(event.target.value) })}
                  />
                </Form.Item>
              </Col>
              <Col span={9}>
                <Form.Item label="平台标签（逗号分隔）">
                  <Input
                    value={book.book.platformTags.join('，')}
                    onChange={(event) => patchMeta({ platformTags: splitComma(event.target.value) })}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={[16, 0]}>
              <Col span={12}>
                <Form.Item label="别名（每行一个）">
                  <Input.TextArea
                    rows={2}
                    value={altTitlesText}
                    onChange={(event) => {
                      setAltTitlesText(event.target.value);
                      patchMeta({ altTitles: splitLines(event.target.value) });
                    }}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label="入选理由（每行一条）">
                  <Input.TextArea
                    rows={2}
                    value={includedReasonText}
                    onChange={(event) => {
                      setIncludedReasonText(event.target.value);
                      patchMeta({ includedReason: splitLines(event.target.value) });
                    }}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={[16, 0]}>
              <Col span={12}>
                <Form.Item label="简介">
                  <Input.TextArea
                    rows={3}
                    value={book.book.synopsis ?? ''}
                    onChange={(event) => patchMeta({ synopsis: event.target.value === '' ? null : event.target.value })}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label="备注">
                  <Input.TextArea
                    rows={3}
                    value={book.book.notes ?? ''}
                    onChange={(event) => patchMeta({ notes: event.target.value === '' ? null : event.target.value })}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={[16, 0]}>
              <Col span={24}>
                <Form.Item label="来源链接">
                  <Input
                    value={book.book.sourceUrl ?? ''}
                    onChange={(event) => patchMeta({ sourceUrl: event.target.value === '' ? null : event.target.value })}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Form>
          <Space wrap>
            <Button
              type="primary"
              onClick={() => {
                void handleSave();
              }}
              loading={saving}
              disabled={enriching}
            >
              保存书目
            </Button>
            <Button
              onClick={() => {
                void handleEnrich();
              }}
              loading={enriching}
              disabled={saving}
            >
              {hasEnrichedMeta ? '重新补齐元数据' : '补齐元数据'}
            </Button>
          </Space>
        </Card>
      ) : null}

      {book ? (
        <Card title="切章与标注概览">
          <Descriptions
            column={2}
            size="small"
            items={[
              {
                key: 'split',
                label: '切章状态',
                children: book.novelSource ? `已入库（${book.chapters.length} 章）` : '尚未入库',
              },
              {
                key: 'sample',
                label: '样本字数',
                children: book.novelSource
                  ? `${book.novelSource.sampledCharCount} 字 / ${book.novelSource.sampledChapterCount} 章`
                  : '—',
              },
              {
                key: 'counts',
                label: '结论 / 引文',
                children: `${book.observations.length} / ${book.evidences.length}`,
              },
              {
                key: 'authors',
                label: '作者关联',
                children: `${book.authors.length} 位`,
              },
            ]}
          />
        </Card>
      ) : null}
    </section>
  );
};
