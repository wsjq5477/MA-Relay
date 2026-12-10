import { useId, useRef, useState } from 'react';

const maxBytes = 128 * 1024 * 1024;
const sha = /^[0-9a-f]{64}$/i;
const messages = {
  idle: '', checking: '正在本机读取和计算，请稍候。',
  failed: '未算出校验值，请重新选择文件。',
  match: '校验值一致：所选文件和你输入的 SHA-256 匹配。',
  mismatch: '校验值不一致：请核对文件版本以及校验值来源。',
};

export default function LocalChecksumVerify() {
  const [expected, setExpected] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState(messages.idle);
  const [busy, setBusy] = useState(false);
  const [computed, setComputed] = useState<{ generation: number; digest: string } | null>(null);
  const [copyStatus,setCopyStatus] = useState('');
  const formatHintId = useId();
  const panel = useRef<HTMLDetailsElement>(null);
  const digestField = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const normalized = expected.trim();
  const formatValid = sha.test(normalized);
  const formatInvalid = normalized !== '' && !formatValid;
  let formatHint = '';
  if (formatInvalid) {
    formatHint = /[^0-9a-f]/i.test(normalized)
      ? '预期 SHA-256 只能包含数字 0–9 和字母 A–F（不区分大小写）。'
      : `预期 SHA-256 需要 64 位，当前为 ${normalized.length} 位。`;
  }
  const oversized = file !== null && file.size > maxBytes;
  function current(ticket: number) {
    return ticket === generation.current && panel.current?.isConnected === true && panel.current.open;
  }
  function invalidate() {
    generation.current++;
    setMessage(messages.idle);
    setComputed(null);
    setCopyStatus('');
  }
  async function operation(kind: 'compute' | 'verify') {
    if (!file || oversized || inFlight.current || !panel.current?.open
      || (kind === 'verify' && !formatValid) || (kind === 'compute' && !!normalized)) return;
    const ticket = ++generation.current;
    inFlight.current = true;
    setBusy(true);setComputed(null);setCopyStatus('');setMessage(messages.checking);
    try {
      const bytes = await file.arrayBuffer();
      if (!current(ticket)) return;
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      if (!current(ticket)) return;
      const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (kind === 'compute') {
        setComputed({ generation: ticket, digest: actual });
        setMessage(messages.idle);
      } else {
        const expectedDigest = normalized.toLowerCase();
        if (actual === expectedDigest) {
          setMessage(messages.match);
        } else {
          const firstDifference = [...actual].findIndex((digit, index) => digit !== expectedDigest[index]);
          const group = Math.floor(firstDifference / 4);
          const start = group * 4;
          setMessage(`${messages.mismatch}首处差异在第 ${group + 1} 组（每组 4 位），`
            + `预期 ${expectedDigest.slice(start, start + 4)}，实际 ${actual.slice(start, start + 4)}。`);
        }
      }
    } catch {
      if (current(ticket)) setMessage(messages.failed);
    } finally {
      inFlight.current = false;
      if (panel.current?.isConnected) setBusy(false);
    }
  }

  return <details ref={panel} className="team-local-checksum" onToggle={event => {
    if (!event.currentTarget.open) invalidate();
  }}>
    <summary onClick={()=>{if(panel.current?.open)invalidate();}}>核对本机文件 SHA-256</summary>
    <section aria-label="本机文件校验">
      <p>可计算校验值给同事，或核对对方提供的校验值。不上传、打开或运行文件，也不验证产物来源。单个文件不超过 128 MiB。</p>
      <form onSubmit={event => { event.preventDefault(); void operation('verify'); }}>
        <label>预期 SHA-256<input type="text" value={expected} spellCheck={false} autoComplete="off" autoCapitalize="none" maxLength={128}
          aria-invalid={formatInvalid || undefined} aria-describedby={formatInvalid ? formatHintId : undefined}
          onChange={event => { invalidate(); setExpected(event.currentTarget.value); }}/></label>
        <div id={formatHintId} aria-live="polite" aria-atomic="true">{formatHint}</div>
        <label>选择本机文件<input type="file" onChange={event => {
          invalidate(); setFile(event.currentTarget.files?.[0] ?? null);
        }}/></label>
        {oversized && <p>所选文件超过 128 MiB，没有读取文件内容。</p>}
        <div className="team-actions">
          <button type="submit" className="btn small" disabled={!file || oversized || !formatValid || busy}>核对文件</button>
          {!normalized && <button type="button" className="btn small" disabled={!file || oversized || busy}
            onClick={()=>void operation('compute')}>计算 SHA-256</button>}
        </div>
      </form>
      <p role="status">{message}</p>
      {computed && <div>
        <label>计算得到的 SHA-256<input ref={digestField} readOnly value={computed.digest}/></label>
        <button type="button" className="btn small" onClick={async event => {
          const trigger=event.currentTarget;
          if (!current(computed.generation)) return;
          setCopyStatus('');
          let copied=true;
          try { await navigator.clipboard.writeText(computed.digest); } catch { copied=false; }
          if (!trigger.isConnected || !current(computed.generation) || digestField.current?.value!==computed.digest) return;
          setCopyStatus(copied?'已复制 SHA-256。':'复制失败，可以手动复制校验值。');
          if (!copied && document.activeElement===trigger) { digestField.current.focus(); digestField.current.select(); }
        }}>复制 SHA-256</button>
        {copyStatus && <p role="status">{copyStatus}</p>}
      </div>}
    </section>
  </details>;
}
