import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Typography } from 'antd';
import { getCommentary, saveCommentary } from '../../api.ts';
import { setLeaveGuard } from '../../router.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';

export const CommentaryEditor = ({ bookId }: { bookId: string }) => {
  const [markdown, setMarkdown] = useState('');
  const [savedMarkdown, setSavedMarkdown] = useState('');
  const [mtimeMs, setMtimeMs] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadCommentary = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    setMessage(null);
    setMarkdown('');
    setSavedMarkdown('');
    setMtimeMs(null);
    try {
      const result = await getCommentary(bookId);
      setMarkdown(result.markdown);
      setSavedMarkdown(result.markdown);
      setMtimeMs(result.mtimeMs);
    } catch (error) {
      setLoadError(error);
    } finally {
      setLoading(false);
    }
  }, [bookId]);

  useEffect(() => {
    void loadCommentary();
  }, [loadCommentary]);

  const dirty = markdown !== savedMarkdown;
  const statusText = loadError !== null ? '' : loading ? '正在加载…' : dirty ? '有未保存修改' : '已保存';

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    const guard = (): boolean => window.confirm('评述有未保存的修改，确定离开当前页面吗？');
    window.addEventListener('beforeunload', handleBeforeUnload);
    setLeaveGuard(guard);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      setLeaveGuard(null);
    };
  }, [dirty]);

  const handleSave = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    setMessage(null);
    try {
      const result = await saveCommentary(bookId, markdown, mtimeMs);
      setSavedMarkdown(markdown);
      setMtimeMs(result.mtimeMs === null ? null : String(result.mtimeMs));
      setMessage(markdown.trim() === '' ? '评述已清空。' : '评述已保存。');
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="commentary-card" title="单书评述">
      <div className="stack">
        {loadError ? <ErrorNotice title="读取评述失败" error={loadError} /> : null}
        {saveError ? <ErrorNotice title="无法保存评述" error={saveError} /> : null}
        {message ? <Alert type="success" showIcon title={message} /> : null}
        {loading ? (
          <Alert type="info" showIcon title="正在读取评述…" />
        ) : (
          <Input.TextArea
            className="commentary-input"
            rows={6}
            value={markdown}
            onChange={(event) => setMarkdown(event.target.value)}
            placeholder="填写本书评述"
            disabled={saving || loadError !== null}
          />
        )}
        <div className="row-between">
          <Typography.Text type="secondary" className="small">
            {statusText}
          </Typography.Text>
          <Button
            type="primary"
            onClick={() => void handleSave()}
            loading={saving}
            disabled={loading || saving || loadError !== null}
          >
            保存评述
          </Button>
        </div>
      </div>
    </Card>
  );
};
