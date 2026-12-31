export const steerPrefix = "已补充到本轮\n";
export const extraHarnesses = ["glm", "kimi", "antigravity", "grok", "pi"] as const;
export const harnesses = ["codex", "opencode", "claude", ...extraHarnesses] as const;
export const defaultCommand = (h: Harness) => h === "glm" ? "glm-acp-agent" : h === "antigravity" ? "agy" : h === "grok" ? "kavo-grok" : h;
export const cliPermissions = (h: Harness) => h === "kimi" || h === "antigravity" || h === "grok";
export function byHarness<T>(create: (h: Harness) => T) {
  return Object.fromEntries(harnesses.map((h) => [h, create(h)])) as Record<Harness, T>;
}
export type Harness = (typeof harnesses)[number];
export type ModelOption = {
  id: string;
  name: string;
  isDefault: boolean;
  images?: boolean;
  efforts: { id: string; description: string }[];
  defaultEffort: string;
};
export type Settings = { model: string; effort: string; mode: "readOnly" | "confirm" | "autoEdit" | "fullAccess" };
export type Project = { removed?: boolean; id: string; path: string; name: string; identity: string };
export type Handoff = { target: Harness; settings: Settings; context: string };
export type SkillRef = { name: string; key: string };
export type ExcerptSource =
  | { kind: "file"; path: string; line: number }
  | { kind: "markdown"; path: string }
  | { kind: "terminal"; number: number; line?: number };
export type QuoteRef = {
  id: string;
  source?: ExcerptSource;
  reply?: boolean;
  turnStart: number;
  messageIndex: number;
  text: string;
  start?: number;
  end?: number;
  prefix?: string;
  suffix?: string;
  comment: string;
};
export type ReviewComment = {
  id: string;
  path: string;
  source: "worktree" | "index" | "branch" | "commit" | "turn";
  version: string;
  side: "old" | "new";
  start: number;
  end: number;
  location: string;
  code: string;
  comment: string;
};
export type Attachment = {
  id: string;
  name: string;
  mime: "image/jpeg" | "image/png" | "text/plain";
  size: number;
  data?: string;
};
export type Draft = {
  handoff?: Handoff;
  harness?: Harness;
  id: string;
  revision: number;
  text: string;
  files: string[];
  skills?: SkillRef[];
  quotes?: QuoteRef[];
  reviews?: ReviewComment[];
  attachments?: Attachment[];
  settings: Settings;
};
export type Binding = {
  id: string;
  harness: Harness;
  command: string;
  threadId: string;
  confirmedModel: string;
};
export type Dispatch = {
  harness: Harness;
  sessionId: string;
  bindingId: string;
  turnKey: string;
  identity: string;
  files: string[];
  skills?: SkillRef[];
  quotes?: QuoteRef[];
  attachments?: Attachment[];
  threadId: string;
};
export type Receipt = Omit<Dispatch, "files" | "skills" | "attachments"> & {
  phase: "bound" | "possible";
  command: string;
};
export type StoredTool = {
  id: string;
  action: string;
  target: string;
  invocation: string;
  cwd: string;
  output: string;
  state: string;
  exitCode?: number | null;
  verdict?: string;
  truncated?: boolean;
  background?: {
    taskId?: string | null;
    description?: string | null;
    startedAt?: number | null;
    completedAt?: number | null;
    outputFile?: string | null;
  } | null;
};
export type Item = { id: string; nativeId: string } & (
  | { kind: "user" | "error" | "status"; text: string }
  | { kind: "reply"; text: string; updatedAt?: number }
  | { kind: "tools"; calls: StoredTool[] }
);
export type Turn = {
  key: string;
  sentAt?: number;
  durationMs?: number;
  bindingId: string;
  turnId: string;
  request: Settings;
  confirmedModel: string;
  consumed: Draft;
  status: "pending" | "completed" | "interrupted" | "notSent" | "failed" | "unknown";
  items: Item[];
};
export type Fork = {
  side?: boolean;
  activity?: string;
  sessionId: string;
  turnKey?: string;
  messages: ({ kind: "user"; text: string } | { kind: "reply"; text: string; updatedAt?: number })[];
};
export type QueueTarget = { harness: Harness; model: string; effort: string; source: string; history: boolean };
export type QueueItem = { key: string; draft: Draft; target?: QueueTarget; fresh?: boolean };
export type QueuePosition = { key: string; index: number; target?: QueueTarget };
export type Prompt = {
  header?: string;
  question: string;
  isOther?: boolean;
  multiSelect?: boolean;
  required?: boolean | null;
  minSelections?: number | null;
  maxSelections?: number | null;
  options?: { label: string; description?: string }[] | null;
};
export type MessageQuestion = {
  turnKey: string;
  nativeId: string;
  bindingId: string;
  threadId: string;
  prompts: Prompt[];
  respondingTurn?: string;
};
export type RecordRow = {
  before?: number;
  pendingQuestions?: MessageQuestion[];
  archived?: boolean;
  pinned?: boolean;
  unread?: boolean;
  dismissedFailure?: boolean;
  fork?: Fork;
  id: string;
  projectId: string;
  identity: string;
  title: string;
  updated: number;
  draft: Draft;
  queued?: Draft;
  queue?: QueueItem[];
  queueEdit?: QueueItem;
  queuePending?: QueuePosition;
  bindings: Binding[];
  activeBindingId: string | null;
  retained?: number;
  contextStarts?: number[];
  opencodeRetained?: number;
  retainedSummaries?: [string, string][];
  turns: Turn[];
  needsReview: boolean;
};
export type Snapshot = {
  deleteSession?: string;
  moveSession?: string;
  freshSession?: string;
  rewind?: { sessionId: string; turnKey: string; restoreFiles: boolean };
  revision: number;
  projects: Project[];
  sessions: RecordRow[];
  current: string;
  preferences: {
    left: boolean;
    right: boolean;
    leftWidth: number;
    rightWidth: number;
    command: string;
    providers?: Partial<Record<(typeof extraHarnesses)[number], { command: string; favorites: string[] }>>;
    opencodeCommand?: string;
    opencodeFavorites?: string[];
    claudeCommand?: string;
    claudeFavorites?: string[];
    lastHarness?: Harness;
    favorites: string[];
  };
};
export type Recovery = {
  deferred?: { id: string; before: number; key: string; status: Turn["status"] }[];
  snapshot: Snapshot | null;
  receipts: Receipt[];
  openCodeSummaries?: [messageId: string, threadId: string][];
};
