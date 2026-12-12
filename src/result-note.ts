import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, open, readFile, unlink } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { BridgeError, clip } from './core.js';
import { safeTerminal } from './terminal.js';

const id = z.string().min(1).max(4096).regex(/^[\w.:-]+$/);
const descriptorSchema = z.object({ mode: z.literal('caller'), url: z.url(), token: z.string().regex(/^[\w-]{43}$/) });
const eventsSchema = z.discriminatedUnion('supported', [
  z.object({ supported: z.literal(false), taskId: id }),
  z.object({
    supported: z.literal(true), taskId: id, cursor: z.number().int().min(0), highestObservedSeq: z.number().int().min(0),
    hasMore: z.boolean(), cursorGap: z.boolean(), detailsTruncated: z.boolean(),
    items: z.array(z.object({ seq: z.number().int().min(1), event: z.object({
      kind: z.string().regex(/^[a-z-]+$/), text: z.string().optional(),
    }) })).max(20),
  }),
]);
const resultSchema = z.object({
  taskId: id, status: z.enum(['succeeded', 'failed', 'cancelled']),
  outcome: z.object({ terminal: z.literal(true), evidence: z.literal('original-task'), businessAcceptance: z.literal('not-evaluated') }),
  invocation: z.object({ taskId: id, requestId: id, agentId: id }),
  result: z.object({ message: z.string(), truncated: z.boolean().optional() }).optional(),
  error: z.object({ code: z.string().regex(/^[\w.-]{1,96}$/) }).optional(),
  events: eventsSchema,
});
const responseSchema = z.object({ result: z.unknown().optional(), error: z.object({ code: z.string().regex(/^[A-Z_0-9]{1,96}$/) }).optional() });
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException)?.code;

async function readResult(descriptorFile: string, taskId: string, metadataOnly: boolean) {
  const info = await lstat(descriptorFile).catch(() => undefined);
  if (!info?.isFile() || info.size > 16384)
    throw new BridgeError('NOTE_DESCRIPTOR_INVALID', '请使用独立调用方原有的私有 MCP 描述文件。');
  let descriptor: z.infer<typeof descriptorSchema>;
  try { descriptor = descriptorSchema.parse(JSON.parse(await readFile(descriptorFile, 'utf8'))); }
  catch { throw new BridgeError('NOTE_DESCRIPTOR_INVALID', '请使用独立调用方原有的私有 MCP 描述文件。'); }
  const url = new URL(descriptor.url);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.pathname !== '/tools' ||
      url.username || url.password || url.search || url.hash)
    throw new BridgeError('NOTE_DESCRIPTOR_INVALID', '描述文件须指向本机 AgentBridge 协作端点。');

  let body;
  try {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { authorization: 'Bearer ' + descriptor.token, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'task_result', args: { taskId, afterSeq: 0, limit: 20 }, callId: randomUUID() }),
    });
    if (response.status === 403) throw new BridgeError('NOTE_ACCESS_DENIED', '调用方凭据不可用，请核对原权限。', 403);
    if (!response.ok) throw Error();
    body = responseSchema.parse(await response.json());
  } catch (error) {
    if (error instanceof BridgeError) throw error;
    throw new BridgeError('NOTE_RESULT_UNAVAILABLE', '无法读取原结果，未写入笔记。', 503);
  }
  if (body.error) {
    const code = metadataOnly ? 'NOTE_RESULT_REFUSED' : body.error.code;
    throw new BridgeError(code, '原结果读取被拒绝，未写入笔记。', 409);
  }
  const parsed = resultSchema.safeParse(body.result);
  if (!parsed.success || parsed.data.taskId !== taskId || parsed.data.invocation.taskId !== taskId || parsed.data.events.taskId !== taskId)
    throw new BridgeError('NOTE_RESULT_UNVERIFIED', '需要同一原任务的明确终态与可核对的结果来源。', 409);
  return parsed.data;
}

function literal(value: string, maxBytes: number): string {
  const { text, truncated } = clip(safeTerminal(value), maxBytes);
  const longest = Math.max(2, ...(text.match(/~+/g) || []).map(run => run.length));
  const fence = '~'.repeat(longest + 1);
  return fence + '\n' + text + '\n' + fence + (truncated ? '\n\n显示内容已截断。' : '');
}

const MAX_MISSING_EVENT_RANGES = 8;

function renderEventReconciliation(events: z.infer<typeof eventsSchema>): string[] {
  const lines = ['## 原事件序号核对', ''];
  if (!events.supported) return [...lines, '- 序号覆盖：不支持'];

  const ranges: string[] = [];
  let incomplete = events.hasMore;
  const addRange = (first: number, last: number) => {
    if (ranges.length < MAX_MISSING_EVENT_RANGES) {
      ranges.push('`' + (first === last ? String(first) : first + '-' + last) + '`');
    } else {
      incomplete = true;
    }
  };

  let previous = 0;
  let largest = 0;
  let ordered = true;
  for (const { seq } of events.items) {
    if (seq <= previous) ordered = false;
    if (seq - previous > 1) addRange(previous + 1, seq - 1);
    previous = seq;
    largest = Math.max(largest, seq);
  }

  const furthest = Math.max(largest, events.cursor);
  const conflicts: string[] = [];
  if (!ordered) conflicts.push('顺序');
  if (events.cursor !== previous) conflicts.push('游标');
  if (furthest > events.highestObservedSeq) conflicts.push('最大序号');
  if (events.hasMore && (largest === 0 || furthest >= events.highestObservedSeq))
    conflicts.push('分页');

  // Gap evidence comes from ordered rows within the reported maximum.
  if (ordered && largest <= events.highestObservedSeq) {
    if (!events.hasMore && previous < events.highestObservedSeq) addRange(previous + 1, events.highestObservedSeq);
    if (events.cursorGap !== (ranges.length > 0)) conflicts.push('缺口');
  }

  const coverage: string[] = [];
  if (conflicts.length) coverage.push('元数据冲突');
  else if (ranges.length) coverage.push('有已知缺口');
  if (events.hasMore) coverage.push('来源标记有后续页');
  if (events.detailsTruncated) coverage.push('来源截断');
  lines.push('- 序号覆盖：' + (coverage.join('、') || '一致'));
  if (conflicts.length) {
    lines.push('- 冲突项：' + conflicts.join('、'), '- 缺失原事件序号：未知');
  } else if (ranges.length) {
    lines.push('- 缺失原事件序号：' + ranges.join('、') + (incomplete ? '（范围不完整）' : ''));
  }
  return lines;
}

function render(view: z.infer<typeof resultSchema>): string {
  const lines = ['# AgentBridge 任务结果', '', '- 原 Task：`' + view.taskId + '`',
    '- 原请求：`' + view.invocation.requestId + '`',
    '- 原任务状态：`' + view.status + '`', '- 业务验收：未评估'];
  if (view.error) lines.push('- 错误代码：`' + view.error.code + '`');
  if (view.result) {
    lines.push('', '## 结果', '', literal(view.result.message, 24576));
    if (view.result.truncated) lines.push('', '来源结果标记为已截断。');
  }
  lines.push('', ...renderEventReconciliation(view.events), '', '## 原事件');
  if (!view.events.supported) return [...lines, '', '原后台未提供可用事件。', ''].join('\n');
  const events = view.events;
  lines.push('', '从原序号 0 读取，本页游标 `' + events.cursor + '`，原任务已观察到 `' + events.highestObservedSeq + '`。',
    '- 后续事件：' + (events.hasMore ? '有' : '无'),
    '- 历史缺口：' + (events.cursorGap ? '有' : '无'));
  for (const row of events.items)
    lines.push('', '### ' + row.seq + ' · `' + row.event.kind + '`', ...(row.event.kind === 'output' && row.event.text ? ['', literal(row.event.text, 1024)] : []));
  return [...lines, ''].join('\n');
}

function renderMetadata(view: z.infer<typeof resultSchema>): string {
  const { events } = view;
  const lines = ['# AgentBridge 任务结果', '',
    '- 笔记模式：`metadata-only`',
    '- 原调用方与原任务核验：通过',
    '- 原任务状态：`' + view.status + '`', '- 业务验收：未评估',
    '', '## 原事件覆盖', ''];
  if (events.supported) {
    lines.push('- 事件读取：支持',
      '- 本页事件数：`' + events.items.length + '`',
      '- 本页游标：`' + events.cursor + '`',
      '- 已观察到的最大序号：`' + events.highestObservedSeq + '`',
      '- 后续事件：' + (events.hasMore ? '有' : '无'),
      '- 历史缺口：' + (events.cursorGap ? '有' : '无'));
  } else {
    lines.push('- 事件读取：不支持');
  }
  return [...lines, '', ...renderEventReconciliation(events), ''].join('\n');
}

async function publishNote(output: string, content: string): Promise<'created' | 'unchanged'> {
  const staged = join(dirname(output), '.bridge-note-' + randomUUID() + '.tmp');
  const bytes = Buffer.from(content);
  const file = await open(staged, 'wx', 0o600).catch(() => {
    throw new BridgeError('NOTE_WRITE_FAILED', '无法在目标目录创建笔记临时文件。', 503);
  });
  try {
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally { await file.close(); }
    // Publish all bytes with a no-replace filesystem operation.
    await link(staged, output);
    return 'created';
  } catch (error) {
    if (errorCode(error) !== 'EEXIST') throw new BridgeError('NOTE_WRITE_FAILED', '无法在目标目录安全新建笔记。', 503);
    const info = await lstat(output).catch(() => undefined);
    if (info?.isFile() && info.size === bytes.length && (await readFile(output).catch(() => undefined))?.equals(bytes)) return 'unchanged';
    throw new BridgeError('NOTE_REVISION_CONFLICT', '目标已有其他版本或内容，请选择新的笔记路径。', 409);
  } finally { await unlink(staged).catch(() => undefined); }
}

export async function readMetadataResultNote(taskId: string, descriptor: string): Promise<string> {
  if (!id.safeParse(taskId).success || !isAbsolute(descriptor))
    throw new BridgeError('INVALID_ARGUMENT', '需要原 Task ID 及私有描述文件的绝对路径。', 400);
  return renderMetadata(await readResult(descriptor, taskId, true));
}

export async function writeResultNote(taskId: string, descriptor: string, output: string, metadataOnly = false) {
  if (!id.safeParse(taskId).success || !isAbsolute(descriptor) || !isAbsolute(output) || extname(output).toLowerCase() !== '.md')
    throw new BridgeError('INVALID_ARGUMENT', '需要原 Task ID、私有描述文件及 Markdown 笔记的绝对路径。');
  const view = await readResult(descriptor, taskId, metadataOnly);
  const content = metadataOnly ? renderMetadata(view) : render(view);
  const state = await publishNote(output, content);
  return { state, sha256: createHash('sha256').update(content).digest('hex') };
}
