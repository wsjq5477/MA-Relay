import { useRef, useState } from 'react';

const maxBytes = 128 * 1024 * 1024;
const sha = /^[0-9a-f]{64}$/i;
type Status = 'idle' | 'checking' | 'failed' | 'match' | 'mismatch';
const messages: Record<Status, string> = {
  idle: '', checking: '正在本机读取和计算，请稍候。',
  failed: '未算出校验值，请重新选择文件。',
  match: '校验值一致：所选文件和你输入的 SHA-256 匹配。',
  mismatch: '校验值不一致：请核对文件版本以及校验值来源。',
};

export default function LocalChecksumVerify() {
  const [expected, setExpected] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const normalized = expected.trim();
  const formatValid = sha.test(normalized);
  const oversized = file !== null && file.size > maxBytes;
  function invalidate() {
    generation.current++;
    setStatus('idle');
  }

  return <details className="team-local-checksum" onToggle={event => {
    if (!event.currentTarget.open) invalidate();
  }}>
    <summary>核对本机文件 SHA-256</summary>
    <section aria-label="本机文件校验">
      <p>只比较你选择的文件和输入的校验值。不上传、打开或运行文件，也不验证产物来源。单个文件不超过 128 MiB。</p>
      <form onSubmit={async event => {
        event.preventDefault();
        if (!file || oversized || !formatValid || inFlight.current) return;
        const trigger = event.currentTarget;
        const current = ++generation.current;
        inFlight.current = true;
        setBusy(true);
        setStatus('checking');
        try {
          const bytes = await file.arrayBuffer();
          if (!trigger.isConnected || current !== generation.current) return;
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          if (!trigger.isConnected || current !== generation.current) return;
          const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
          setStatus(actual === normalized.toLowerCase() ? 'match' : 'mismatch');
        } catch {
          if (trigger.isConnected && current === generation.current) setStatus('failed');
        } finally {
          inFlight.current = false;
          if (trigger.isConnected) setBusy(false);
        }
      }}>
        <label>预期 SHA-256<input type="text" value={expected} spellCheck={false} autoComplete="off" autoCapitalize="none" maxLength={128}
          onChange={event => { invalidate(); setExpected(event.currentTarget.value); }}/></label>
        {!!normalized && !formatValid && <p>请输入 64 位十六进制校验值。</p>}
        <label>选择本机文件<input type="file" onChange={event => {
          invalidate(); setFile(event.currentTarget.files?.[0] ?? null);
        }}/></label>
        {oversized && <p>所选文件超过 128 MiB，没有读取文件内容。</p>}
        <button type="submit" className="btn small" disabled={!file || oversized || !formatValid || busy}>核对文件</button>
      </form>
      <p role="status">{messages[status]}</p>
    </section>
  </details>;
}
