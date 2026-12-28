// Wire format for the local workspace. Empty strings mean "not confirmed" for
// native ids and options. Live callbacks and approval tokens never cross it.
export const steerPrefix = "已补充到本轮\n";
export const harnesses = ["codex", "opencode", "claude"] as const;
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
export type QuoteRef = {
  id: string;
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
  source: "worktree" | "index" | "turn";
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
  data?: string; // During import only. Discard once the first save commits.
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
  /** A command the CLI keeps running past its turn, with the CLI's task record. */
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
  sessionId: string;
  turnKey?: string;
  messages: ({ kind: "user"; text: string } | { kind: "reply"; text: string; updatedAt?: number })[];
};
export type QueueTarget = { harness: Harness; model: string; effort: string; source: string; history: boolean };
export type QueueItem = { key: string; draft: Draft; target?: QueueTarget };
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
  pendingQuestions?: MessageQuestion[];
  archived?: boolean;
  fork?: Fork;
  id: string;
  projectId: string;
  identity: string;
  title: string;
  updated: number;
  draft: Draft;
  queued?: Draft; // v11 only
  queue?: QueueItem[];
  queueEdit?: QueueItem;
  queuePending?: QueuePosition;
  bindings: Binding[];
  activeBindingId: string | null;
  retained?: number;
  retainedSummaries?: [string, string][];
  turns: Turn[];
  needsReview: boolean;
};
export type Snapshot = {
  deleteSession?: string;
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
    opencodeCommand?: string;
    opencodeFavorites?: string[];
    claudeCommand?: string;
    claudeFavorites?: string[];
    lastHarness?: Harness;
    favorites: string[];
  };
};
export type Recovery = {
  snapshot: Snapshot | null;
  receipts: Receipt[];
  openCodeSummaries?: [messageId: string, threadId: string][];
};
