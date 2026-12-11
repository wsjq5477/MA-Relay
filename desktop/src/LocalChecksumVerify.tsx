import { useId, useRef, useState } from 'react';

const maxBytes = 128 * 1024 * 1024;
const maxBatchFiles = 8;
const batchSelectionHint = `请选择 2–${maxBatchFiles} 个清单中的文件，总计不超过 128 MiB。`;
const maxExpectedLength = 512;
const maxManifestLength = 8192;
const maxManifestEntries = 32;
const sha = /^[0-9a-f]{64}$/i;
const manifestLine = /^([0-9a-f]{64}) [ *]([^/\\:\x00-\x1f\x7f-\x9f]+)$/i;
const lineBreak = /[\r\n\u0085\u2028\u2029]/;
const manifestControl = /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029]|\r(?!\n)/;
const manifestLimitHint = `未核对：清单最多 ${maxManifestLength} 个字符。`;
const manifestFormatHint = '未核对：请使用 SHA256SUMS 格式，文件名须为不含路径的名称。';
const messages = {
  idle: '', checking: '正在本机读取和计算，请稍候。',
  failed: '未算出校验值，请重新选择文件。',
  match: '校验值一致：所选文件和你输入的 SHA-256 匹配。',
  mismatch: '校验值不一致：请核对文件版本以及校验值来源。',
};

type CoverageResult = 'match' | 'mismatch';
const coverageLabels = { match: '一致', mismatch: '不一致', untested: '未核对' };

function parseManifest(text: string): { entries?: Map<string, string>; error?: string } {
  if (manifestControl.test(text)) return { error: manifestFormatHint };
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  if (lines.length > maxManifestEntries) return { error: `未核对：清单最多 ${maxManifestEntries} 条。` };

  const entries = new Map<string, string>();
  for (const line of lines) {
    const entry = manifestLine.exec(line);
    if (!entry) return { error: manifestFormatHint };
    const [, hash, name] = entry;
    if (!hash || !name || name !== name.trim() || name === '.' || name === '..') return { error: manifestFormatHint };
    if (entries.has(name)) return { error: '未核对：清单包含重复的文件名。' };
    entries.set(name, hash.toLowerCase());
  }
  return { entries };
}

function batchSelectionError(files: File[], entries: Map<string, string>) {
  if (files.length < 2 || files.length > maxBatchFiles) return batchSelectionHint;
  const names = new Set<string>();
  let total = 0;
  for (const selectedFile of files) {
    if (names.has(selectedFile.name)) return '未核对：批量选择包含重复的文件名。';
    if (!entries.has(selectedFile.name)) return '未核对：批量选择包含清单中没有的文件名。';
    names.add(selectedFile.name);
    total += selectedFile.size;
    if (total > maxBytes) return '未核对：所选文件总大小超过 128 MiB。';
  }
  return '';
}

export default function LocalChecksumVerify() {
  const [expected, setExpected] = useState('');
  const [pasteRejected, setPasteRejected] = useState(false);
  const [manifestMode, setManifestMode] = useState(false);
  const [manifestText, setManifestText] = useState('');
  const [manifestInputError, setManifestInputError] = useState('');
  const [coverage, setCoverage] = useState<Map<string, CoverageResult> | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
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
  const withinInputLimit = !pasteRejected && expected.length <= maxExpectedLength && !lineBreak.test(expected);
  const manifest = withinInputLimit ? manifestLine.exec(expected) : null;
  const basename = manifest?.[2];
  const manifestDigest = manifest && basename && basename === basename.trim() && basename !== '.' && basename !== '..'
    ? manifest[1] : undefined;
  const expectedDigest = withinInputLimit
    ? (sha.test(normalized) ? normalized : manifestDigest)?.toLowerCase() : undefined;
  const hasExpected = !withinInputLimit || normalized !== '';
  const formatInvalid = hasExpected && expectedDigest === undefined;
  const nameMismatch = Boolean(expectedDigest && basename && file && basename !== file.name);
  let formatHint = '';
  if (!withinInputLimit) {
    formatHint = `请粘贴单行内容，最多 ${maxExpectedLength} 个字符。`;
  } else if (formatInvalid && /^[0-9a-f]{64}\s/i.test(normalized)) {
    formatHint = '请使用 SHA256SUMS 格式，文件名中不能包含路径。';
  } else if (formatInvalid) {
    formatHint = /[^0-9a-f]/i.test(normalized)
      ? '预期 SHA-256 只能包含数字 0–9 和字母 A–F（不区分大小写）。'
      : `预期 SHA-256 需要 64 位，当前为 ${normalized.length} 位。`;
  }
  const parsedManifest = manifestMode && manifestText && !manifestInputError
    ? parseManifest(manifestText) : undefined;
  const manifestEntries = parsedManifest?.entries;
  const activeDigest = manifestMode ? (file ? manifestEntries?.get(file.name) : undefined) : expectedDigest;
  const activeNameMismatch = !manifestMode && nameMismatch;
  const manifestError = manifestInputError || parsedManifest?.error;
  const manifestHint = manifestError || (!batchMode && manifestEntries && file && !activeDigest
    ? '未核对：清单中没有与所选文件名完全一致的条目。' : '');
  const oversized = file !== null && file.size > maxBytes;
  const batchError = batchMode && manifestEntries
    ? batchSelectionError(batchFiles, manifestEntries) : batchSelectionHint;
  function current(ticket: number) {
    return ticket === generation.current && panel.current?.isConnected === true && panel.current.open;
  }
  function invalidate() {
    generation.current++;
    setMessage(messages.idle);
    setComputed(null);
    setCopyStatus('');
  }
  function resetManifestCoverage() {
    invalidate();
    setCoverage(null);
  }
  async function readDigest(selectedFile: File, ticket: number) {
    const bytes = await selectedFile.arrayBuffer();
    if (!current(ticket)) return;
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  async function operation(kind: 'compute' | 'verify' | 'batch') {
    if (inFlight.current || !panel.current?.open) return;
    if (kind === 'batch') {
      if (!batchMode || batchError) return;
    } else if (batchMode || !file || oversized
      || (kind === 'verify' ? !activeDigest || activeNameMismatch : manifestMode || hasExpected)) return;
    const ticket = ++generation.current;
    inFlight.current = true;
    setBusy(true);setComputed(null);setCopyStatus('');setMessage(messages.checking);
    try {
      if (kind === 'batch') {
        const outcomes = new Map<string, CoverageResult>();
        let matches = 0;
        for (const selectedFile of batchFiles) {
          const actual = await readDigest(selectedFile, ticket);
          if (actual === undefined || !current(ticket)) return;
          const outcome = actual === manifestEntries?.get(selectedFile.name) ? 'match' : 'mismatch';
          outcomes.set(selectedFile.name, outcome);
          if (outcome === 'match') matches++;
        }
        if (coverage) {
          setCoverage(previous => previous && new Map([...previous, ...outcomes]));
        }
        setMessage(`所选文件核对完成：一致 ${matches} 个，不一致 ${outcomes.size - matches} 个。`);
        return;
      }
      if (!file) return;
      const actual = await readDigest(file, ticket);
      if (actual === undefined || !current(ticket)) return;
      if (kind === 'compute') {
        setComputed({ generation: ticket, digest: actual });
        setMessage(messages.idle);
      } else if (activeDigest) {
        const outcome = actual === activeDigest ? 'match' : 'mismatch';
        if (manifestMode && coverage) {
          setCoverage(previous => previous && new Map(previous).set(file.name, outcome));
        }
        if (outcome === 'match') {
          setMessage(messages.match);
        } else {
          const firstDifference = [...actual].findIndex((digit, index) => digit !== activeDigest[index]);
          const group = Math.floor(firstDifference / 4);
          const start = group * 4;
          setMessage(`${messages.mismatch}首处差异在第 ${group + 1} 组（每组 4 位），`
            + `预期 ${activeDigest.slice(start, start + 4)}，实际 ${actual.slice(start, start + 4)}。`);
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
    if (!event.currentTarget.open) resetManifestCoverage();
  }}>
    <summary onClick={() => { if (panel.current?.open) resetManifestCoverage(); }}>核对本机文件 SHA-256</summary>
    <section aria-label="本机文件校验">
      <p>可计算校验值给同事，或粘贴 64 位校验值或一行 SHA256SUMS 进行核对。不上传、打开或运行文件，也不验证产物来源。单个文件不超过 128 MiB。</p>
      <button type="button" className="btn small" style={{maxInlineSize: "100%", whiteSpace: "normal", overflowWrap: "anywhere"}} onClick={() => {
        resetManifestCoverage();
        setManifestMode(!manifestMode);
        setBatchMode(false);
        setBatchFiles([]);
      }}>{manifestMode ? '使用单行校验值' : '使用多行 SHA256SUMS 清单'}</button>
      <form onSubmit={event => { event.preventDefault(); void operation('verify'); }}>
        {manifestMode ? <label>SHA256SUMS 清单<textarea rows={4} style={{display: "block", width: "100%", minWidth: 0, boxSizing: "border-box"}} value={manifestText} spellCheck={false} autoCapitalize="none"
          aria-invalid={Boolean(manifestError) || undefined} aria-describedby={formatHintId}
          onPaste={event => {
            const input = event.currentTarget;
            const pasted = event.clipboardData.getData('text/plain');
            const selectionLength = input.selectionEnd - input.selectionStart;
            const tooLong = pasted.length > 2 * maxManifestLength
              || input.value.length - selectionLength + pasted.replace(/\r\n/g, '\n').length > maxManifestLength;
            if (!tooLong && !manifestControl.test(pasted)) return;
            event.preventDefault();
            resetManifestCoverage();
            setManifestInputError(tooLong ? manifestLimitHint : manifestFormatHint);
          }}
          onChange={event => {
            const text = event.currentTarget.value;
            resetManifestCoverage();
            setManifestInputError(text.length > maxManifestLength ? manifestLimitHint : '');
            if (text.length <= maxManifestLength) setManifestText(text);
          }}/></label> : <label>预期 SHA-256<input type="text" value={expected} spellCheck={false} autoComplete="off" autoCapitalize="none" maxLength={maxExpectedLength}
          aria-invalid={formatInvalid || undefined} aria-describedby={formatInvalid ? formatHintId : undefined}
          onPaste={event => {
            const input = event.currentTarget;
            const pasted = event.clipboardData.getData('text/plain');
            if (!pasted) return;
            const selectionLength = (input.selectionEnd ?? 0) - (input.selectionStart ?? 0);
            if (input.value.length - selectionLength + pasted.length > maxExpectedLength || lineBreak.test(pasted)) {
              event.preventDefault();
              invalidate();
              setPasteRejected(true);
            } else {
              setPasteRejected(false);
            }
          }}
          onChange={event => { invalidate(); setPasteRejected(false); setExpected(event.currentTarget.value); }}/></label>}
        <div id={formatHintId} aria-live="polite" aria-atomic="true">{manifestMode
          ? manifestHint || `最多 ${maxManifestEntries} 条、${maxManifestLength} 个字符，文件名区分大小写。`
          : formatHint}</div>
        {manifestEntries && <div role="group" aria-label="清单核对覆盖">
          <label><input type="checkbox" checked={coverage !== null} onChange={event => {
            invalidate();
            setCoverage(event.currentTarget.checked ? new Map() : null);
          }}/>记录各文件名的核对结果</label>
          {coverage && <>
            <button type="button" className="btn small" onClick={() => {
              invalidate();
              setCoverage(new Map());
            }}>清空核对记录</button>
            <p aria-live="polite" aria-atomic="true">未核对 {manifestEntries.size - coverage.size} / {manifestEntries.size}</p>
            <ul style={{overflowWrap: 'anywhere'}}>
              {[...manifestEntries.keys()].map(name => <li key={name}>
                <bdi>{name}</bdi> · {coverageLabels[coverage.get(name) ?? 'untested']}
              </li>)}
            </ul>
          </>}
        </div>}
        {manifestMode && <label><input type="checkbox" checked={batchMode} onChange={event => {
          invalidate();
          setBatchMode(event.currentTarget.checked);
          setBatchFiles([]);
        }}/>批量核对所选文件</label>}
        {batchMode && <div role="group" aria-label="批量核对">
          <label>选择一批本机文件<input type="file" multiple onChange={event => {
            invalidate();
            const selected = Array.from(event.currentTarget.files ?? []);
            setBatchFiles(selected);
            setCoverage(previous => {
              if (!previous || !selected.some(candidate => previous.has(candidate.name))) return previous;
              const next = new Map(previous);
              for (const candidate of selected) next.delete(candidate.name);
              return next;
            });
          }}/></label>
          <p aria-live="polite">{batchError || batchSelectionHint}</p>
          <button type="button" className="btn small" disabled={Boolean(batchError) || busy}
            onClick={() => void operation('batch')}>核对所选文件</button>
        </div>}
        <div hidden={batchMode}>
          <label>选择本机文件<input type="file" onChange={event => {
            const selectedFile = event.currentTarget.files?.[0] ?? null;
            invalidate();
            setFile(selectedFile);
            if (selectedFile && coverage?.has(selectedFile.name)) {
              const nextCoverage = new Map(coverage);
              nextCoverage.delete(selectedFile.name);
              setCoverage(nextCoverage);
            }
          }}/></label>
          {oversized && <p>所选文件超过 128 MiB，没有读取文件内容。</p>}
          <div className="team-actions">
            <button type="submit" className="btn small" disabled={!file || oversized || !activeDigest || activeNameMismatch || busy}>核对文件</button>
            {!manifestMode && !hasExpected && <button type="button" className="btn small" disabled={!file || oversized || busy}
              onClick={()=>void operation('compute')}>计算 SHA-256</button>}
          </div>
        </div>
      </form>
      <p role="status">{activeNameMismatch ? '清单中的文件名与所选文件不一致。' : message}</p>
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
