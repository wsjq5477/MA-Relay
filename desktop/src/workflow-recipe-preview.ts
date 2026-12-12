const identifier = /^[a-z][a-z0-9-]{0,46}$/;
const outputKinds = ["text", "commit", "artifact", "artifact-check"] as const;
type Output = (typeof outputKinds)[number];
const dataflowRoles = ["artifactSource", "checkedArtifact"] as const;
type DataflowRole = (typeof dataflowRoles)[number];
type StepCondition = { input: number; option: number };
type RoleUsage = { position: number; binding: "invoker" | "team"; unconditionalSteps: number; conditionalSteps: number };

type StepRoleSummary = { position: number; rolePosition: number; binding: RoleUsage["binding"] };
type StepRole = { roleId: string; display: StepRoleSummary };
const stepRoleProjections = new WeakMap<object, {
  recipeId: string;
  steps: ReadonlyMap<string, StepRole>;
}>();

const starterArtifact = {
  id: "collect", name: "整理示例条目", role: "author",
  prompt: "汇总虚构条目，形成供核对的材料。", output: "artifact",
};

const starterRecipes = {
  text: {
    name: "按详略整理文本",
    inputs: [{ id: "detail", name: "详略", choices: ["简要", "详细"] }],
    steps: [
      { id: "outline", name: "写摘要", role: "author", prompt: "概括虚构主题。", output: "text" },
      {
        id: "expand", name: "补充细节", role: "author", prompt: "补充虚构主题的背景。",
        output: "text", when: { input: "detail", equals: "详细" },
      },
    ],
  },
  commit: {
    name: "审查后声明 Git 提交",
    inputs: [],
    steps: [{
      id: "revise", name: "审查示例变更", role: "author",
      prompt: "说明设想中的变更目的和审查要点。", output: "commit", reviewBefore: true,
    }],
  },
  artifact: {
    name: "声明产物与摘要",
    inputs: [],
    steps: [starterArtifact],
  },
  "artifact-check": {
    name: "核对前序产物并记录结果",
    inputs: [],
    steps: [
      starterArtifact,
      {
        id: "verify", name: "核对材料", role: "author", prompt: "描述对示例材料的完整性核对。",
        output: "artifact-check", artifactSource: "collect",
      },
      {
        id: "summarize", name: "写核对摘要", role: "author", prompt: "记录示例核对结论。",
        output: "text", checkedArtifact: "verify",
      },
    ],
  },
} satisfies Record<Output, { name: string; inputs: unknown[]; steps: unknown[] }>;

export function workflowRecipeStarterJson(kind: Output) {
  return JSON.stringify({
    schemaVersion: 1,
    id: `starter-${kind}`,
    version: "1.0.0",
    roles: [{ id: "author", name: "示例编写者", binding: "invoker" }],
    ...starterRecipes[kind],
  }, null, 2);
}

export type WorkflowRecipeInvalidReason = "malformed" | "unsupported" | "unknown-dependency";

export class WorkflowRecipeValidationError extends Error {
  readonly reason: WorkflowRecipeInvalidReason;

  constructor(reason: WorkflowRecipeInvalidReason) {
    super("Invalid workflow recipe");
    this.reason = reason;
  }
}

function requireValid(test: unknown, reason: WorkflowRecipeInvalidReason = "malformed"): asserts test {
  if (!test) throw new WorkflowRecipeValidationError(reason);
}

function record(value: unknown, keys: readonly string[]) {
  requireValid(value !== null && typeof value === "object" && !Array.isArray(value));
  const row = value as Record<string, unknown>;
  requireValid(Object.keys(row).every(key => keys.includes(key)), "unsupported");
  return row;
}

function list(value: unknown, max: number): unknown[] {
  requireValid(Array.isArray(value) && value.length <= max);
  return value;
}

function string(value: unknown, max: number): string {
  requireValid(typeof value === "string" && value.length <= max);
  return value;
}

function id(value: unknown): string {
  const text = string(value, 47);
  requireValid(identifier.test(text));
  return text;
}

function namedRows(value: unknown, max: number, fields: string[]) {
  const seen = new Set<string>();
  return list(value, max).map(item => {
    const row = record(item, ["id", "name", ...fields]);
    const key = id(row.id);
    requireValid(!seen.has(key));
    seen.add(key);
    string(row.name, 160);
    return { key, row };
  });
}

function strictPortableJson(paste: string): unknown {
  let compact = "", quoted = false, escape = false, depth = 0;
  for (const char of paste) {
    if (quoted) {
      compact += char;
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') {
      compact += char; quoted = true;
    } else if (!/\s/.test(char)) {
      compact += char;
      if (char === "[" || char === "{") requireValid(++depth <= 16);
      else if (char === "]" || char === "}") requireValid(--depth >= 0);
    }
  }
  requireValid(!quoted && depth === 0);
  let value: unknown;
  try {
    value = JSON.parse(paste);
  } catch (error) {
    if (error instanceof SyntaxError) throw new WorkflowRecipeValidationError("malformed");
    throw error;
  }
  // The projected recipe accepts exported JSON, without duplicate or ambiguous keys.
  requireValid(JSON.stringify(value) === compact);
  return value;
}

export function previewWorkflowRecipe(paste: string) {
  requireValid(paste.length <= 64 * 1024);
  const recipe = record(strictPortableJson(paste), [
    "schemaVersion", "id", "name", "version", "inputs", "roles", "steps",
  ]);
  requireValid(typeof recipe.schemaVersion === "number" && Number.isInteger(recipe.schemaVersion));
  requireValid(recipe.schemaVersion === 1, "unsupported");
  const recipeId = id(recipe.id);
  string(recipe.name, 160);
  requireValid(string(recipe.version, 64).trim().length > 0);

  const inputs = new Map(
    namedRows(recipe.inputs, 32, ["choices"]).map(({ key, row }, index) => {
      const choices = row.choices === undefined
        ? []
        : list(row.choices, 32).map(choice => string(choice, 160).trim());
      requireValid(choices.every(Boolean) && new Set(choices).size === choices.length);
      return [key, { ordinal: index + 1, choices }] as const;
    }),
  );

  const roles = new Map(
    namedRows(recipe.roles, 16, ["binding"]).map(({ key, row }, index) => {
      const binding = row.binding;
      requireValid(typeof binding === "string");
      requireValid(binding === "invoker" || binding === "team", "unsupported");
      return [key, {position:index+1,binding,unconditionalSteps:0,conditionalSteps:0} as RoleUsage] as const;
    }),
  );
  const steps = namedRows(recipe.steps, 64, [
    "role", "prompt", "exclusiveInput", "output", "artifactSource",
    "reviewBefore", "checkedArtifact", "reportFailure", "artifactRoot", "when",
  ]);
  requireValid(steps.length > 0);

  const stepRoles = new Map<string, StepRole>();
  const earlier = new Map<string, { role: string; output: Output | undefined; position: number }>();
  const dataflowEdges: { from: number; to: number; role: DataflowRole }[] = [];
  const outputs = new Set<Output>();
  const stepShapes: { binding: "invoker" | "team"; output: Output | undefined; review: boolean; condition: boolean; exclusive: boolean }[] = [];
  const stepConditions: (StepCondition | null)[] = [];
  const stepExclusiveInputs: (number | null)[] = [];
  let artifactRootCount = 0;
  for (const { key, row } of steps) {
    const position = stepShapes.length + 1;
    const role = id(row.role);
    const usage = roles.get(role);
    requireValid(usage !== undefined, "unknown-dependency");
    string(row.prompt, 8192);
    const exclusiveInput = row.exclusiveInput === undefined
      ? null
      : inputs.get(id(row.exclusiveInput));
    requireValid(exclusiveInput !== undefined, "unknown-dependency");
    if (row.artifactRoot !== undefined) {
      string(row.artifactRoot, 1024);
      artifactRootCount++;
    }
    requireValid(row.reviewBefore === undefined || row.reviewBefore === true);
    requireValid(row.reportFailure === undefined || row.reportFailure === true);

    requireValid(row.output === undefined || typeof row.output === "string");
    const output = outputKinds.find(kind => kind === row.output);
    requireValid(row.output === undefined || output !== undefined, "unsupported");
    if (row.artifactSource !== undefined) {
      const source = earlier.get(id(row.artifactSource));
      requireValid(source !== undefined, "unknown-dependency");
      requireValid(source.output === "artifact", "unsupported");
      dataflowEdges.push({ from: source.position, to: position, role: "artifactSource" });
    }
    if (row.checkedArtifact !== undefined) {
      const check = earlier.get(id(row.checkedArtifact));
      requireValid(check !== undefined, "unknown-dependency");
      requireValid(check.output === "artifact-check" && check.role === role, "unsupported");
      dataflowEdges.push({ from: check.position, to: position, role: "checkedArtifact" });
    }
    let condition: StepCondition | null = null;
    if (row.when !== undefined) {
      const when = record(row.when, ["input", "equals"]);
      const equals = string(when.equals, 160);
      const input = inputs.get(id(when.input));
      requireValid(input !== undefined, "unknown-dependency");
      const option = input.choices.indexOf(equals) + 1;
      requireValid(option > 0, "unknown-dependency");
      condition = { input: input.ordinal, option };
    }

    if (condition === null) usage.unconditionalSteps++; else usage.conditionalSteps++;
    stepConditions.push(condition);
    stepExclusiveInputs.push(exclusiveInput?.ordinal ?? null);
    stepShapes.push({
      binding: usage.binding,
      output,
      review: row.reviewBefore === true,
      condition: condition !== null,
      exclusive: exclusiveInput !== null,
    });
    stepRoles.set(key, {
      roleId: role,
      display: { position, rolePosition: usage.position, binding: usage.binding },
    });
    earlier.set(key, { role, output, position });
    if (output !== undefined) outputs.add(output);
  }

  dataflowEdges.sort((left, right) => left.to - right.to || left.from - right.from);
  const preview = {
    roleBindings: [...roles.values()].map(row=>row.binding),
    roleUsage: [...roles.values()],
    inputChoiceCounts: [...inputs.values()].map(({ choices }) => choices.length),
    stepConditions,
    stepExclusiveInputs,
    outputKinds: [...outputs],
    stepCount: steps.length,
    artifactRootCount,
    stepRoleOrdinals: [...stepRoles.values()].map(({ display }) => display.rolePosition),
    stepShapes,
    dataflowEdges,
  };
  stepRoleProjections.set(preview, { recipeId, steps: stepRoles });
  choiceProjections.set(preview, projectChoices(recipeId, inputs));
  return preview;
}

type Preview = ReturnType<typeof previewWorkflowRecipe>;

type RehearsalBranch = "matches" | "skipped" | "unknown";
type RehearsalStatus = RehearsalBranch | "review" | "blocked";
type ScenarioSelection = Readonly<Partial<Record<number, number>>>;
type RehearsalEvidence = {
  branches: readonly RehearsalBranch[];
  statuses: readonly RehearsalStatus[];
  traces: ReadonlyMap<number, { origins: readonly number[] }>;
  pendingByStep: ReadonlyMap<number, readonly number[]>;
};
type ReceiverCondition = StepCondition & { step: number; selected: number | undefined };
type RequirementOrigin = { kind: "review"; step: number } | (ReceiverCondition & { kind: "condition" });

export function rehearsalStatus(condition: StepCondition | null, selected: ScenarioSelection): RehearsalBranch {
  if (condition === null) return "matches";
  const option = selected[condition.input];
  if (option === undefined) return "unknown";
  return option === condition.option ? "matches" : "skipped";
}

export function sortedPositions(positions: number[]) {
  return [...new Set(positions)].sort((left, right) => left - right);
}

export function deriveReceiverConditionConflicts(preview: Preview, position: number) {
  const required = new Set([position]);
  // These v1 references are mandatory and sorted by receiver. Each source precedes its receiver.
  for (const { from, to, role } of [...preview.dataflowEdges].reverse()) {
    if (required.has(to) && (role === "artifactSource" || role === "checkedArtifact")) {
      required.add(from);
    }
  }

  const byInput = new Map<number, { step: number; option: number }[]>();
  for (const [index, condition] of preview.stepConditions.entries()) {
    if (!condition || !required.has(index + 1)) continue;
    const requirements = byInput.get(condition.input) ?? [];
    requirements.push({ step: index + 1, option: condition.option });
    byInput.set(condition.input, requirements);
  }

  return [...byInput]
    .sort(([left], [right]) => left - right)
    .flatMap(([input, requirements]) =>
      new Set(requirements.map(({ option }) => option)).size > 1 ? [{ input, requirements }] : [],
    );
}

export function deriveRehearsalEvidence(preview: Preview, selected: ScenarioSelection) {
  const branches = preview.stepConditions.map(condition => rehearsalStatus(condition, selected));
  const statuses: RehearsalStatus[] = [];
  const traces = new Map<number, { sources: number[]; origins: number[]; pending: number[] }>();
  const pendingByStep = new Map<number, number[]>();
  for (const [index, branch] of branches.entries()) {
    const position = index + 1;
    if (branch !== "matches") {
      statuses.push(branch);
      if (branch === "unknown") pendingByStep.set(position, [position]);
      continue;
    }
    const shape = preview.stepShapes[index];
    if (!shape) {
      statuses.push("unknown");
      pendingByStep.set(position, [position]);
      continue;
    }
    if (shape.review) {
      statuses.push("review");
      continue;
    }
    const sources = [...new Set(preview.dataflowEdges.filter(({ to }) => to === position).map(({ from }) => from))];
    const blockers = sources.filter(from => {
      const status = statuses[from - 1];
      return status === "skipped" || status === "review" || status === "blocked";
    });
    const pending = sortedPositions(sources.flatMap(from => pendingByStep.get(from) ?? []));
    pendingByStep.set(position, pending);
    statuses.push(blockers.length ? "blocked" : pending.length ? "unknown" : "matches");
    if (blockers.length) {
      traces.set(position, {
        sources: blockers,
        origins: sortedPositions(blockers.flatMap(from => traces.get(from)?.origins ?? [from])),
        pending,
      });
    }
  }
  return { branches, statuses, traces, pendingByStep };
}

export function deriveReceiverRequirements(
  preview: Preview,
  position: number,
  selected: Readonly<Partial<Record<number, number>>>,
  { branches, statuses, traces, pendingByStep }: RehearsalEvidence,
) {
  const branch = branches[position - 1] ?? "unknown";
  function conditionAt(step: number): ReceiverCondition | null {
    const condition = preview.stepConditions[step - 1];
    return condition ? { ...condition, step, selected: selected[condition.input] } : null;
  }

  const references = branch === "matches" ? preview.dataflowEdges.filter(({ to }) => to === position)
    .map(({ from, role }) => {
      const status = statuses[from - 1] ?? "unknown";
      const blockers = traces.get(from)?.origins ?? (status === "skipped" || status === "review" ? [from] : []);
      const positions = new Set([...blockers, ...(pendingByStep.get(from) ?? [])]);
      const origins = [...positions].flatMap((step): RequirementOrigin[] => {
        if (statuses[step - 1] === "review") return [{ kind: "review", step }];
        const condition = conditionAt(step);
        return condition ? [{ kind: "condition", ...condition }] : [];
      });
      return { from, role, status, origins };
    }) : [];

  return {
    branch,
    trigger: branch === "matches" ? null : conditionAt(position),
    review: branch === "matches" && preview.stepShapes[position - 1]?.review === true,
    references,
  };
}

export function compareWorkflowRecipeRoles(before: Preview, after: Preview) {
  const old = stepRoleProjections.get(before);
  const next = stepRoleProjections.get(after);
  if (!old || !next) return { kind: "unavailable" } as const;
  if (old.recipeId !== next.recipeId) return { kind: "different-definition" } as const;

  const changes: { kind: "assignment" | "binding"; before: StepRoleSummary; after: StepRoleSummary }[] = [];
  for (const [id, previous] of old.steps) {
    const current = next.steps.get(id);
    if (!current) continue;
    const kind = previous.roleId !== current.roleId ? "assignment"
      : previous.display.binding !== current.display.binding ? "binding" : undefined;
    if (kind) changes.push({ kind, before: { ...previous.display }, after: { ...current.display } });
  }
  return { kind: "compared", changes } as const;
}

type ChoiceInput = { ordinal: number; count: number };
type ChoiceProjection = {
  identity: string;
  inputs: Map<string, { input: ChoiceInput; fingerprint: string }>;
};
const choiceProjections = new WeakMap<object, Promise<ChoiceProjection | null>>();

async function choiceFingerprint(subtle: SubtleCrypto, value: string | string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function projectChoices(
  recipeId: string,
  inputs: ReadonlyMap<string, { ordinal: number; choices: string[] }>,
): Promise<ChoiceProjection | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const [identity, rows] = await Promise.all([
      choiceFingerprint(subtle, recipeId),
      Promise.all(Array.from(inputs, async ([id, { ordinal, choices }]) => {
        const [key, fingerprint] = await Promise.all([
          choiceFingerprint(subtle, id),
          choices.length ? choiceFingerprint(subtle, choices) : "",
        ]);
        return [key, { input: { ordinal, count: choices.length }, fingerprint }] as const;
      })),
    ]);
    return { identity, inputs: new Map(rows) };
  } catch {
    return null;
  }
}

export async function compareWorkflowRecipeChoices(before: Preview, after: Preview) {
  const [old, next] = await Promise.all([choiceProjections.get(before), choiceProjections.get(after)]);
  if (!old || !next) return { kind: "unavailable" } as const;
  if (old.identity !== next.identity) return { kind: "different-definition" } as const;

  const changes: { before: ChoiceInput | undefined; after: ChoiceInput | undefined }[] = [];
  for (const key of new Set([...old.inputs.keys(), ...next.inputs.keys()])) {
    const previous = old.inputs.get(key);
    const current = next.inputs.get(key);
    if ((previous?.fingerprint ?? "") === (current?.fingerprint ?? "")) continue;
    changes.push({ before: previous?.input, after: current?.input });
  }
  return { kind: "compared", changes } as const;
}

export async function alignWorkflowRecipeScenarioInputs(before: Preview, after: Preview) {
  const [old, next] = await Promise.all([choiceProjections.get(before), choiceProjections.get(after)]);
  if (!old || !next) return { kind: "unavailable" } as const;
  if (old.identity !== next.identity) return { kind: "different-definition" } as const;
  if (old.inputs.size !== before.inputChoiceCounts.length || next.inputs.size !== after.inputChoiceCounts.length) {
    return { kind: "ambiguous-input" } as const;
  }

  const conditionalInputs = (preview: Preview) => new Set(
    preview.stepConditions.flatMap(condition => condition ? [condition.input] : []),
  );
  const oldUsed = conditionalInputs(before);
  const newUsed = conditionalInputs(after);
  const inputs: { before: number; after: number; count: number }[] = [];
  for (const key of new Set([...old.inputs.keys(), ...next.inputs.keys()])) {
    const previous = old.inputs.get(key);
    const current = next.inputs.get(key);
    if ((!previous || !oldUsed.has(previous.input.ordinal)) &&
        (!current || !newUsed.has(current.input.ordinal))) continue;
    if (!previous || !current) return { kind: "missing-input" } as const;
    if (!previous.fingerprint || previous.fingerprint !== current.fingerprint ||
        previous.input.count !== current.input.count) {
      return { kind: "changed-choices" } as const;
    }
    inputs.push({ before: previous.input.ordinal, after: current.input.ordinal, count: previous.input.count });
  }
  return { kind: "aligned", inputs: inputs.sort((left, right) => left.before - right.before) } as const;
}

export type WorkflowRecipeScenarioRequirement =
  | { kind: "reference"; step: number; role: DataflowRole }
  | (RequirementOrigin & { via?: number });

function scenarioReceivers(
  preview: Preview,
  steps: ReadonlyMap<string, StepRole>,
  selected: ScenarioSelection,
  inputKey: (input: number) => number | undefined,
) {
  const stepKeys = new Map(Array.from(steps, ([key, { display }]) => [display.position, key] as const));
  const evidence = deriveRehearsalEvidence(preview, selected);
  const receiving = new Set(preview.dataflowEdges.map(({ to }) => to));
  const activeConditions = new Map<number, Set<number>>();
  for (const [index, branch] of evidence.branches.entries()) {
    if (branch !== "matches") continue;
    const position = index + 1;
    const conditions = new Set(preview.stepConditions[index] ? [position] : []);
    // Follow the same propagation boundary as the rehearsal evidence.
    if (evidence.statuses[index] !== "review") {
      for (const { from, to } of preview.dataflowEdges) {
        if (to !== position) continue;
        for (const step of activeConditions.get(from) ?? []) conditions.add(step);
      }
    }
    activeConditions.set(position, conditions);
  }

  type Receiver = { position: number; status: RehearsalStatus; branch: RehearsalBranch };
  const receivers = new Map<string, { receiver: Receiver; facts: Map<string, WorkflowRecipeScenarioRequirement> }>();
  for (const [key, { display: { position } }] of steps) {
    if (!receiving.has(position)) continue;
    const facts = new Map<string, WorkflowRecipeScenarioRequirement>();
    function add(fact: WorkflowRecipeScenarioRequirement) {
      const source = stepKeys.get(fact.step);
      const identity = fact.kind === "reference" ? [fact.kind, source, fact.role]
        : [fact.kind, source, fact.via === undefined ? null : stepKeys.get(fact.via),
          ...(fact.kind === "condition" ? [inputKey(fact.input), fact.option] : [])];
      facts.set(JSON.stringify(identity), fact);
    }
    function addCondition(step: number, via?: number) {
      const condition = preview.stepConditions[step - 1];
      if (condition) add({ kind: "condition", ...condition, step, selected: selected[condition.input], ...(via === undefined ? {} : { via }) });
    }
    const { branch, review, references } = deriveReceiverRequirements(preview, position, selected, evidence);
    addCondition(position);
    if (review) add({ kind: "review", step: position });
    for (const { from, role, origins } of references) {
      add({ kind: "reference", step: from, role });
      for (const origin of origins) add({ ...origin, via: from });
      for (const step of activeConditions.get(from) ?? []) addCondition(step, from);
    }
    receivers.set(key, { receiver: { position, branch, status: evidence.statuses[position - 1] ?? "unknown" }, facts });
  }
  return receivers;
}

export function compareWorkflowRecipeScenarioRequirements(
  before: Preview,
  after: Preview,
  alignment: Awaited<ReturnType<typeof alignWorkflowRecipeScenarioInputs>>,
  selected: ScenarioSelection,
) {
  if (alignment.kind !== "aligned") return alignment;
  const old = stepRoleProjections.get(before);
  const next = stepRoleProjections.get(after);
  if (!old || !next) return { kind: "unavailable" } as const;
  if (old.recipeId !== next.recipeId) return { kind: "different-definition" } as const;

  const inputKeys = new Map(alignment.inputs.map(input => [input.before, input.after] as const));
  const nextSelected: ScenarioSelection = Object.fromEntries(
    alignment.inputs.map(input => [input.after, selected[input.before]]),
  );
  const oldReceivers = scenarioReceivers(before, old.steps, selected, input => inputKeys.get(input));
  const nextReceivers = scenarioReceivers(after, next.steps, nextSelected, input => input);
  const rows = [...new Set([...oldReceivers.keys(), ...nextReceivers.keys()])].map(key => {
    const previous = oldReceivers.get(key);
    const current = nextReceivers.get(key);
    const keys = new Set([...(previous?.facts.keys() ?? []), ...(current?.facts.keys() ?? [])]);
    const facts = [...keys].map(fact => {
      const before = previous?.facts.get(fact);
      const after = current?.facts.get(fact);
      const requirement = before ?? after;
      const other = before ? current : previous;
      const gated = requirement?.kind !== "condition" || requirement.via !== undefined;
      const kind = before && after ? "shared" : gated && other?.receiver.branch === "unknown"
        ? "unknown" : before ? "removed" : "added";
      return { before, after, kind } as const;
    });
    return { before: previous?.receiver, after: current?.receiver, facts };
  });
  return { kind: "compared", rows } as const;
}

export function compareWorkflowRecipeReferences(before: Preview, after: Preview) {
  const old = stepRoleProjections.get(before);
  const next = stepRoleProjections.get(after);
  if (!old || !next) return { kind: "unavailable" } as const;
  if (old.recipeId !== next.recipeId) return { kind: "different-definition" } as const;

  function references(preview: Preview, steps: ReadonlyMap<string, StepRole>) {
    const ids = [...steps.keys()]; // Recorded in declaration order.
    const refs = new Map<string, { source: string; edge: Preview["dataflowEdges"][number] }>();
    for (const { from, to, role } of preview.dataflowEdges) {
      const source = ids[from - 1];
      const receiver = ids[to - 1];
      if (!source || !receiver) return undefined;
      refs.set(`${receiver}:${role}`, { source, edge: { from, to, role } });
    }
    return refs;
  }

  const left = references(before, old.steps);
  const right = references(after, next.steps);
  if (!left || !right) return { kind: "unavailable" } as const;
  const changes = [...new Set([...left.keys(), ...right.keys()])].flatMap(key => {
    const a = left.get(key);
    const b = right.get(key);
    const role = a?.edge.role ?? b?.edge.role;
    const kind = !a ? "added" : !b ? "removed" : a.source !== b.source ? "changed"
      : a.edge.from !== b.edge.from || a.edge.to !== b.edge.to ? "moved" : undefined;
    return role && kind ? [{ kind, role, before: a?.edge, after: b?.edge } as const] : [];
  });
  return { kind: "compared", changes } as const;
}

export function compareWorkflowRecipeDataflow(before: Preview, after: Preview) {
  const sourcePositions = ({ dataflowEdges }: Preview) => new Map<string, number>(
    dataflowEdges.map(({ from, to, role }) => [`${to}:${role}`, from] as const),
  );
  const oldSources = sourcePositions(before);
  const newSources = sourcePositions(after);
  const sharedSteps = Math.min(before.stepCount, after.stepCount);

  return Array.from({ length: sharedSteps }, (_, index) =>
    dataflowRoles.flatMap(role => {
      const reference = `${index + 1}:${role}`;
      const oldSource = oldSources.get(reference);
      const newSource = newSources.get(reference);
      return oldSource === newSource ? [] : [{ role, oldSource, newSource }];
    }),
  );
}
