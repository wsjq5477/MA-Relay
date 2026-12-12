import { useId, useRef, useState } from 'react';

const maxBytes = 128 * 1024 * 1024;
const maxBatchFiles = 8;
const batchSelectionHint = `请选择 2–${maxBatchFiles} 个清单中的文件，总计不超过 128 MiB。`;
const maxExpectedLength = 512;
const maxManifestLength = 8192;
const maxManifestEntries = 32;
const sha = /^[0-9a-f]{64}$/i;
const manifestLine = /^([0-9a-f]{64}) [ *]([^/\\:\x00-\x1f\x7f-\x9f]+)$/i;
const pathManifestLine = /^[0-9a-f]{64} [ *]([^\\:\x00-\x1f\x7f-\x9f]*\/[^\\:\x00-\x1f\x7f-\x9f]*)$/i;
const lineBreak = /[\r\n\u0085\u2028\u2029]/;
const manifestControl = /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029]|\r(?!\n)/;
const manifestLimitHint = `未核对：清单最多 ${maxManifestLength} 个字符。`;
const manifestFormatHint = '未核对：请使用 SHA256SUMS 格式，文件名须为不含路径的名称。';
const messages = {
  idle: '', checking: '正在本机读取和计算，请稍候。',
  failed: '未算出校验值，请重新选择文件。',
  unavailable: '当前环境不支持本机 SHA-256 计算。恢复支持后，请点击原按钮重试，无需重选文件。',
  match: '校验值一致：所选文件和你输入的 SHA-256 匹配。',
  mismatch: '校验值不一致：请核对文件版本以及校验值来源。',
};

type CoverageResult = 'match' | 'mismatch';
type BatchResult = CoverageResult | 'unreadable';
const coverageLabels = { match: '一致', mismatch: '不一致', untested: '未核对' };
const batchLabels = { ...coverageLabels, unreadable: '未能读取或计算' };

function parseManifest(text: string): { entries?: Map<string, string>; error?: string } {
  if (manifestControl.test(text)) return { error: manifestFormatHint };
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  if (lines.length > maxManifestEntries) return { error: `未核对：清单最多 ${maxManifestEntries} 条。` };

  const entries = new Map<string, string>();
  for (const [index, line] of lines.entries()) {
    const entry = manifestLine.exec(line);
    if (!entry) {
      const path = pathManifestLine.exec(line)?.[1];
      if (!path || path.trim() !== path) return { error: manifestFormatHint };
      return { error: `未核对：第 ${index + 1} 行包含路径。请向发布方索取仅含文件名的 SHA256SUMS 清单。`
        + '也可将原清单中已有的无路径条目原样复制到单独的清单中。' };
    }
    const [, hash, name] = entry;
    if (!hash || !name || name !== name.trim() || name === '.' || name === '..') return { error: manifestFormatHint };
    if (entries.has(name)) return { error: '未核对：清单包含重复的文件名。' };
    entries.set(name, hash.toLowerCase());
  }
  return { entries };
}

function batchSelectionError(files: File[], entries?: Map<string, string>) {
  if (files.length < 2 || files.length > maxBatchFiles) return batchSelectionHint;
  if (new Set(files.map(file => file.name)).size !== files.length) {
    return '未核对：所选文件中有同名文件，仅凭文件名无法确定校验值对应哪个文件。'
      + '请确认文件来源，每个文件名只选一个文件。';
  }
  if (!entries) return batchSelectionHint;
  let total = 0;
  for (const selectedFile of files) {
    if (!entries.has(selectedFile.name)) return '未核对：批量选择包含清单中没有的文件名。';
    total += selectedFile.size;
    if (total > maxBytes) return '未核对：所选文件总大小超过 128 MiB。';
  }
  return '';
}

function manifestPasteError(input: HTMLTextAreaElement, pasted: string) {
  const selectionLength = input.selectionEnd - input.selectionStart;
  const tooLong = pasted.length > 2 * maxManifestLength
    || input.value.length - selectionLength + pasted.replace(/\r\n/g, '\n').length > maxManifestLength;
  if (tooLong) return manifestLimitHint;
  return manifestControl.test(pasted) ? manifestFormatHint : '';
}

const comparisonLabels = { added: '新增', removed: '移除', changed: '变更', same: '相同' };
type ComparisonInput = { text: string; error?: string };

function ManifestComparison() {
  const [original, setOriginal] = useState<ComparisonInput>({ text: '' });
  const [updated, setUpdated] = useState<ComparisonInput>({ text: '' });
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const hintId = useId();
  const fields = [
    { label: '原 SHA256SUMS 清单', input: original, setInput: setOriginal },
    { label: '新 SHA256SUMS 清单', input: updated, setInput: setUpdated },
  ].map(field => {
    const { text, error } = field.input;
    const parsed: ReturnType<typeof parseManifest> = error ? { error } : text ? parseManifest(text) : {};
    return { ...field, ...parsed };
  });
  const baseEntries = fields[0]?.entries;
  const newEntries = fields[1]?.entries;
  const rows: { name: string; change: keyof typeof comparisonLabels }[] = [];
  if (baseEntries && newEntries) {
    for (const [name, oldDigest] of baseEntries) {
      const newDigest = newEntries.get(name);
      const change = newDigest === undefined ? 'removed' : newDigest === oldDigest ? 'same' : 'changed';
      rows.push({ name, change });
    }
    for (const name of newEntries.keys()) {
      if (!baseEntries.has(name)) rows.push({ name, change: 'added' });
    }
  }
  const visibleRows = differencesOnly ? rows.filter(row => row.change !== 'same') : rows;

  return <details>
    <summary>比较 SHA256SUMS 清单</summary>
    <div role="group" aria-label="清单声明比较">
      {fields.map(({ label, input, setInput, error }, index) => <div key={label}>
        <label>{label}<textarea rows={4} style={{display: 'block', width: '100%', minWidth: 0, boxSizing: 'border-box'}}
          value={input.text} spellCheck={false} autoCapitalize="none"
          aria-invalid={Boolean(error) || undefined} aria-describedby={`${hintId}-${index}`}
          onPaste={event => {
            const error = manifestPasteError(event.currentTarget, event.clipboardData.getData('text/plain'));
            if (!error) return;
            event.preventDefault();
            setInput(previous => ({ ...previous, error }));
          }}
          onChange={event => {
            const text = event.currentTarget.value;
            if (text.length > maxManifestLength) setInput(previous => ({ ...previous, error: manifestLimitHint }));
            else setInput({ text });
          }}/></label>
        <div id={`${hintId}-${index}`} aria-live="polite">{error}</div>
      </div>)}
      {baseEntries && newEntries && <div role="group" aria-label="清单声明比较结果">
        <label><input type="checkbox" checked={differencesOnly}
          onChange={event => setDifferencesOnly(event.currentTarget.checked)}/>仅显示差异</label>
        {visibleRows.length ? <ul style={{overflowWrap: 'anywhere'}}>
          {visibleRows.map(({ name, change }) => <li key={name}>
            <bdi style={{whiteSpace: 'pre-wrap'}}>{name}</bdi> · {comparisonLabels[change]}
          </li>)}
        </ul> : <p>没有声明差异。</p>}
      </div>}
    </div>
  </details>;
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
  const [batchResults, setBatchResults] = useState<Map<File, BatchResult> | null>(null);
  const [batchNeedsRecheck, setBatchNeedsRecheck] = useState(false);
  const [hideMatches, setHideMatches] = useState(false);
  const [message, setMessage] = useState(messages.idle);
  const [busy, setBusy] = useState(false);
  const [computed, setComputed] = useState<{ generation: number; digest: string } | null>(null);
  const [copyStatus,setCopyStatus] = useState('');
  const formatHintId = useId();
  const panel = useRef<HTMLDetailsElement>(null);
  const digestField = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const inFlight = useRef<'batch' | 'single' | null>(null);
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
  const batchError = batchMode ? batchSelectionError(batchFiles, manifestEntries) : batchSelectionHint;
  const retryFiles = batchResults
    ? batchFiles.filter(selectedFile => batchResults.get(selectedFile) === 'unreadable') : [];
  const visibleBatchRows = batchResults && manifestEntries
    ? [...manifestEntries.keys()].flatMap((name, index) => {
      const selectedFile = batchFiles.find(candidate => candidate.name === name);
      if (!selectedFile) return [];
      const result: BatchResult | 'untested' = batchResults.get(selectedFile) ?? 'untested';
      return hideMatches && result === 'match' ? [] : [{ name, line: index + 1, result }];
    }) : [];
  function current(ticket: number) {
    return ticket === generation.current && panel.current?.isConnected === true && panel.current.open;
  }
  function invalidate() {
    generation.current++;
    setMessage(messages.idle);
    setComputed(null);
    setCopyStatus('');
  }
  function resetBatchResults(inputChanged = false) {
    invalidate();
    setBatchNeedsRecheck(inputChanged && batchMode && inFlight.current === 'batch');
    setBatchResults(null);
    setHideMatches(false);
  }
  function resetManifestCoverage(inputChanged = false) {
    resetBatchResults(inputChanged);
    setCoverage(null);
  }
  async function readDigest(selectedFile: File, ticket: number, subtle: SubtleCrypto) {
    const bytes = await selectedFile.arrayBuffer();
    if (!current(ticket)) return;
    let digest: ArrayBuffer;
    try {
      digest = await subtle.digest('SHA-256', bytes);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotSupportedError')) throw error;
      if (current(ticket)) setMessage(messages.unavailable);
      return;
    }
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  async function operation(kind: 'compute' | 'verify' | 'batch' | 'retry') {
    if (inFlight.current || !panel.current?.open) return;
    const checkingBatch = kind === 'batch' || kind === 'retry';
    if (checkingBatch) {
      if (!batchMode || batchError || (kind === 'batch' ? batchResults !== null : retryFiles.length === 0)) return;
    } else if (batchMode || !file || oversized
      || (kind === 'verify' ? !activeDigest || activeNameMismatch : manifestMode || hasExpected)) return;
    const ticket = ++generation.current;
    inFlight.current = checkingBatch ? 'batch' : 'single';
    setBatchNeedsRecheck(false);
    setBusy(true);setComputed(null);setCopyStatus('');setMessage(messages.checking);
    try {
      const subtle = globalThis.crypto?.subtle;
      if (typeof subtle?.digest !== 'function') {
        setMessage(messages.unavailable);
        return;
      }
      if (checkingBatch) {
        const files = kind === 'retry' ? retryFiles : batchFiles;
        const outcomes = new Map(batchResults ?? []);
        for (const selectedFile of files) {
          let actual: string | undefined;
          try {
            actual = await readDigest(selectedFile, ticket, subtle);
          } catch {
            if (!current(ticket)) return;
            outcomes.set(selectedFile, 'unreadable');
            continue;
          }
          if (actual === undefined || !current(ticket)) return;
          outcomes.set(selectedFile, actual === manifestEntries?.get(selectedFile.name) ? 'match' : 'mismatch');
        }
        setBatchResults(outcomes);
        setCoverage(previous => {
          if (!previous) return previous;
          const next = new Map(previous);
          for (const selectedFile of files) {
            const outcome = outcomes.get(selectedFile);
            if (outcome === 'match' || outcome === 'mismatch') next.set(selectedFile.name, outcome);
            else next.delete(selectedFile.name);
          }
          return next;
        });
        let matches = 0;
        let mismatches = 0;
        for (const outcome of outcomes.values()) {
          if (outcome === 'match') matches++;
          if (outcome === 'mismatch') mismatches++;
        }
        const unreadable = outcomes.size - matches - mismatches;
        const counts = `一致 ${matches} 个，不一致 ${mismatches} 个`;
        setMessage(unreadable
          ? `所选文件核对未完成：${counts}，未能读取或计算 ${unreadable} 个。`
          : `所选文件核对完成：${counts}。`);
        return;
      }
      if (!file) return;
      const actual = await readDigest(file, ticket, subtle);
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
      inFlight.current = null;
      if (panel.current?.isConnected) setBusy(false);
    }
  }

  const batchRecovery = busy
    ? '所选文件或清单已更改。请等待上次核对结束，旧结果将被忽略。'
    : batchError ? '上次核对已失效。请先检查清单和所选文件。'
      : '已忽略上次核对结果。请点击“核对所选文件”重新核对。';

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
            const error = manifestPasteError(event.currentTarget, event.clipboardData.getData('text/plain'));
            if (!error) return;
            event.preventDefault();
            resetManifestCoverage();
            setManifestInputError(error);
          }}
          onChange={event => {
            const text = event.currentTarget.value;
            resetManifestCoverage(true);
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
          resetBatchResults();
          setBatchMode(event.currentTarget.checked);
          setBatchFiles([]);
        }}/>批量核对所选文件</label>}
        {batchMode && <div role="group" aria-label="批量核对">
          <label>选择一批本机文件<input type="file" multiple onChange={event => {
            resetBatchResults(true);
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
          <button type="button" className="btn small"
            disabled={Boolean(batchError) || busy || (batchResults !== null && retryFiles.length === 0)}
            onClick={() => void operation(retryFiles.length ? 'retry' : 'batch')}>
            {retryFiles.length ? '重试未能读取或计算的文件' : '核对所选文件'}
          </button>
          {batchResults && <>
            <label><input type="checkbox" checked={hideMatches}
              onChange={event => setHideMatches(event.currentTarget.checked)}/>隐藏一致项</label>
            {visibleBatchRows.length ? <ul style={{overflowWrap: 'anywhere'}}>
              {visibleBatchRows.map(({ name, line, result }) => <li key={name}>
                第 {line} 行 · <bdi>{name}</bdi> · {batchLabels[result]}
              </li>)}
            </ul> : <p>所选文件均一致。</p>}
          </>}
        </div>}
        <div hidden={batchMode}>
          <label>选择本机文件<input type="file" onChange={event => {
            const selectedFile = event.currentTarget.files?.[0] ?? null;
            resetBatchResults();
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
      <p role="status">{activeNameMismatch ? '清单中的文件名与所选文件不一致。'
        : batchNeedsRecheck ? batchRecovery : message}</p>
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
      <ManifestComparison/>
    </section>
  </details>;
}
