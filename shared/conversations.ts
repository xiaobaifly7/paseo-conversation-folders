/** Presentation-only query policy shared by manual and automatic trees. */
export type SortBy = 'activity' | 'created' | 'title' | 'manual';
export type ConversationFilter = 'all' | 'running' | 'attention' | 'errors';
export interface ConversationOptions { members?: readonly {hostId:string;agentId:string}[]; parents?: ReadonlySet<string>; pinned?: ReadonlySet<string>; showCounts?: boolean; loadingColor?: string; collapseVersion?: number; allCollapsed?: boolean; freshFolderId?: string; loadingEffect?: 'spinner' | 'orbit' | 'pulse' | 'dots' | 'bars'; sortBy: SortBy; sortDirection: 'asc' | 'desc'; filter: ConversationFilter; search: string; workspaceKeys?: readonly string[] }
export interface ConversationSnapshot { id: string; hostId: string; title: string | null; status: string; createdAt: string; lastActivityAt: string; requiresAttention: boolean; attentionReason: string | null; workspace?: { key: string }; background?: boolean; parentAgent?: { key: string } | null }
export const defaultConversationOptions: ConversationOptions = { sortBy: 'activity', sortDirection: 'desc', filter: 'all', search: '' };
// A prompt that opens with a pasted session id would spend a whole title line on it; search still sees the full title.
const leadingIds = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[\s,，:：;；、.。-]*)+/i;
export const shownTitle = (title: string) => title.replace(leadingIds, '').trim() || title;
export function matchesConversation(agent: ConversationSnapshot, options: ConversationOptions): boolean {
  // Background agents are helpers Paseo keeps out of tabs and lists; orchestrator runs would bury real conversations.
  if (agent.background) return false;
  // Subtasks sit under their visible parent conversation; search and status filters still find them directly.
  if (options.parents && agent.parentAgent && options.parents.has(agent.parentAgent.key) && !options.search.trim() && options.filter === 'all') return false;
  if (options.pinned?.has(`${agent.hostId}:${agent.id}`) && !options.search.trim() && options.filter === 'all') return false;
  if (options.members && !options.members.some(member => member.hostId === agent.hostId && member.agentId === agent.id)) return false;
  if (options.workspaceKeys && (!agent.workspace || !options.workspaceKeys.includes(agent.workspace.key))) return false;
  if (options.search.trim() && !(agent.title || 'Untitled conversation').toLocaleLowerCase().includes(options.search.trim().toLocaleLowerCase())) return false;
  if (options.filter === 'running') return agent.status === 'running' || agent.status === 'initializing';
  if (options.filter === 'attention') return agent.requiresAttention;
  if (options.filter === 'errors') return agent.status === 'error' || agent.attentionReason === 'error';
  return true;
}
const isRunning = (agent: ConversationSnapshot) => agent.status === 'running' || agent.status === 'initializing';
const titleCollator = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }) : null;
const cmpText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export function conversationOrder(options: ConversationOptions, order: readonly string[] = [], ownerHost?: string) {
  const ranks = options.sortBy === 'manual' ? new Map(order.map((id, index) => [id, index])) : null;
  const desc = options.sortDirection === 'desc';
  return (a: ConversationSnapshot, b: ConversationSnapshot): number => {
    if (options.sortBy === 'manual') {
      const rankA = ranks!.get(ownerHost ? (ownerHost === a.hostId ? a.id : `host-agent:${JSON.stringify([a.hostId, a.id])}`) : a.id) ?? Number.MAX_SAFE_INTEGER, rankB = ranks!.get(ownerHost ? (ownerHost === b.hostId ? b.id : `host-agent:${JSON.stringify([b.hostId, b.id])}`) : b.id) ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      return cmpText(a.id, b.id);
    }
    if (options.sortBy === 'activity') {
      // A running conversation's last activity moves on every message, so several running ones would keep swapping.
      // Running ones count as the newest activity and keep their creation order among themselves.
      const runningA = isRunning(a), runningB = isRunning(b);
      if (runningA !== runningB) return (runningA ? -1 : 1) * (desc ? 1 : -1);
      if (runningA) { const created = cmpText(a.createdAt || '', b.createdAt || ''); return (desc ? -created : created) || cmpText(a.id, b.id); }
    }
    if (options.sortBy === 'title') {
      const aTitle = a.title || '', bTitle = b.title || '';
      const compared = titleCollator ? titleCollator.compare(aTitle, bTitle) : aTitle.localeCompare(bTitle, undefined, { numeric: true, sensitivity: 'base' });
      return (desc ? -compared : compared) || cmpText(a.id, b.id);
    }
    const field = options.sortBy === 'created' ? 'createdAt' : 'lastActivityAt';
    const compared = cmpText(a[field] || '', b[field] || '');
    return (desc ? -compared : compared) || cmpText(a.id, b.id);
  };
}

export type AgentTimeBucket = 'today' | 'yesterday' | 'week' | 'month' | 'older';
export interface IndexedAgentRef {
  readonly kind: 'agent';
  readonly key: string;
  readonly hostId: string;
  readonly id: string;
}
export interface IndexedAgent extends ConversationSnapshot {
  readonly ref: IndexedAgentRef;
  readonly key: string;
  readonly memberKey: string;
  readonly workspaceKey: string;
  readonly workspace: { readonly key: string };
  readonly parentAgentKey: string | null;
  readonly parentAgent: { readonly key: string } | null;
  readonly background: boolean;
  readonly running: boolean;
  readonly state: string;
  readonly isQuietSubtask: boolean;
  readonly runningActivityBucket: AgentTimeBucket | null;
}
export interface AgentIndex {
  readonly all: readonly IndexedAgent[];
  readonly nonBackground: readonly IndexedAgent[];
  readonly nonBackgroundRefs: readonly IndexedAgentRef[];
  readonly nonBackgroundKeySet: ReadonlySet<string>;
  readonly byMemberKey: ReadonlyMap<string, IndexedAgent>;
  readonly byKey: ReadonlyMap<string, IndexedAgent>;
  readonly byHost: ReadonlyMap<string, readonly IndexedAgent[]>;
  readonly nonBackgroundByHost: ReadonlyMap<string, readonly IndexedAgent[]>;
  readonly byWorkspace: ReadonlyMap<string, readonly IndexedAgent[]>;
  readonly subtasksByParent: ReadonlyMap<string, readonly IndexedAgentRef[]>;
  readonly alertedParents: ReadonlySet<string>;
  readonly activeCandidates: readonly IndexedAgent[];
}
export interface ProjectGroupEntry {
  readonly key: string;
  readonly title: string | null;
  readonly items: readonly { readonly kind: 'workspace'; readonly key: string; readonly hostId: string; readonly id: string }[];
}

const FIELD_SEP = '\x1f';
const JSON_PREFIX = 'J\x1f';
const EMPTY_BUCKET_MAP: ReadonlyMap<string, AgentTimeBucket> = new Map();
const defaultLatestFirst = conversationOrder(defaultConversationOptions);
const stateUrgency = (state: string) => state === 'permission' || state === 'error' ? 0 : state === 'updated' ? 1 : 2;

let cachedMidnightMs = 0;
let cachedNextMidnightMs = 0;
let encodedSnapshotCache = new WeakMap<object, string>();
const decodedGroupCache = new WeakMap<object, IndexedAgent>();

function todayMidnightMs(now = Date.now()): number {
  if (now < cachedMidnightMs || now >= cachedNextMidnightMs) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    cachedMidnightMs = start.getTime();
    cachedNextMidnightMs = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1).getTime();
    encodedSnapshotCache = new WeakMap<object, string>();
  }
  return cachedMidnightMs;
}

function fastTimeBucket(timestamp: string | null | undefined, now = Date.now()): AgentTimeBucket {
  const time = timestamp ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(time)) return 'older';
  const days = (todayMidnightMs(now) - time) / 86400000;
  return days <= 0 ? 'today' : days <= 1 ? 'yesterday' : days <= 7 ? 'week' : days <= 30 ? 'month' : 'older';
}

function computeAgentState(status: string, requiresAttention: boolean, attentionReason: string | null): string {
  if (status === 'running' || status === 'initializing') return 'running';
  if (status === 'error' || (requiresAttention && attentionReason === 'error')) return 'error';
  if (requiresAttention && attentionReason === 'permission') return 'permission';
  if (requiresAttention) return 'updated';
  return status === 'idle' || attentionReason === 'finished' ? 'finished' : 'idle';
}

function parseMemberRef(ownerHost: string, value: string): { hostId: string; agentId: string } {
  if (value.startsWith('host-agent:')) {
    try {
      const pair = JSON.parse(value.slice(11));
      if (Array.isArray(pair) && pair.length === 2 && pair.every(part => typeof part === 'string')) {
        return { hostId: pair[0], agentId: pair[1] };
      }
    } catch { /* retain an old literal ID */ }
  }
  return { hostId: ownerHost, agentId: value };
}

/**
 * Encode the sidebar-relevant fields of an agent snapshot into a single group key so one
 * useAgents subscription feeds the entire sidebar index. Running agents fold lastActivityAt
 * to their calendar day bucket because running rows sort by createdAt, avoiding re-renders
 * on every streaming heartbeat while keeping status/attention/title updates immediate.
 */
export function encodeAgentGroupKey(agent: {
  ref?: { key?: string; hostId?: string; id?: string };
  hostId: string;
  id: string;
  workspace?: { key: string };
  parentAgent?: { key: string } | null;
  background?: boolean;
  title?: string | null;
  status?: string;
  requiresAttention?: boolean;
  attentionReason?: string | null;
  createdAt?: string;
  lastActivityAt?: string;
}, now = Date.now()): string {
  todayMidnightMs(now);
  const cached = encodedSnapshotCache.get(agent);
  if (cached !== undefined) return cached;

  const refKey = agent.ref?.key ?? `${agent.hostId}:${agent.id}`;
  const hostId = agent.hostId ?? '';
  const id = agent.id ?? '';
  const workspaceKey = agent.workspace?.key ?? '';
  const parentKey = agent.parentAgent?.key ?? '';
  const bg = agent.background ? '1' : '0';
  const status = agent.status ?? 'idle';
  const running = status === 'running' || status === 'initializing';
  const attn = agent.requiresAttention ? '1' : '0';
  const reason = agent.attentionReason ?? '';
  const createdAt = agent.createdAt ?? '';
  const activity = running ? `R:${fastTimeBucket(agent.lastActivityAt, now)}` : (agent.lastActivityAt ?? '');
  const title = agent.title ?? null;

  let encoded: string;
  if (
    refKey.includes(FIELD_SEP) || hostId.includes(FIELD_SEP) || id.includes(FIELD_SEP) ||
    workspaceKey.includes(FIELD_SEP) || parentKey.includes(FIELD_SEP) || status.includes(FIELD_SEP) ||
    reason.includes(FIELD_SEP) || createdAt.includes(FIELD_SEP) || activity.includes(FIELD_SEP)
  ) {
    encoded = JSON_PREFIX + JSON.stringify([refKey, hostId, id, workspaceKey, parentKey, bg, status, attn, reason, createdAt, activity, title]);
  } else {
    encoded = `${refKey}${FIELD_SEP}${hostId}${FIELD_SEP}${id}${FIELD_SEP}${workspaceKey}${FIELD_SEP}${parentKey}${FIELD_SEP}${bg}${FIELD_SEP}${status}${FIELD_SEP}${attn}${FIELD_SEP}${reason}${FIELD_SEP}${createdAt}${FIELD_SEP}${activity}${FIELD_SEP}${title === null ? '0' : '1'}${FIELD_SEP}${title ?? ''}`;
  }

  encodedSnapshotCache.set(agent, encoded);
  return encoded;
}

export const AGENT_INDEX_QUERY = {
  groupBy: (agent: any) => encodeAgentGroupKey(agent),
};

function decodeAgentGroup(group: { key: string; items: readonly any[] }): IndexedAgent | null {
  const cached = decodedGroupCache.get(group);
  if (cached) return cached;

  const rawItem = group.items[0];
  const rawKey = group.key;
  let refKey: string, hostId: string, id: string, workspaceKey: string, parentKey: string, bg: string, status: string, attn: string, reason: string, createdAt: string, activity: string, title: string | null;

  if (rawKey.startsWith(JSON_PREFIX)) {
    const arr = JSON.parse(rawKey.slice(JSON_PREFIX.length));
    [refKey, hostId, id, workspaceKey, parentKey, bg, status, attn, reason, createdAt, activity, title] = arr;
  } else {
    const parts: string[] = [];
    let pos = 0;
    for (let i = 0; i < 12; i++) {
      const idx = rawKey.indexOf(FIELD_SEP, pos);
      if (idx === -1) return null;
      parts.push(rawKey.slice(pos, idx));
      pos = idx + 1;
    }
    const rest = rawKey.slice(pos);
    [refKey, hostId, id, workspaceKey, parentKey, bg, status, attn, reason, createdAt, activity] = parts;
    title = parts[11] === '1' ? rest : null;
  }

  const ref: IndexedAgentRef = rawItem && typeof rawItem === 'object' && rawItem.kind === 'agent' && typeof rawItem.key === 'string'
    ? rawItem
    : { kind: 'agent', key: rawItem?.key ?? refKey, hostId: rawItem?.hostId ?? hostId, id: rawItem?.id ?? id };

  const requiresAttention = attn === '1';
  const attentionReason = reason || null;
  const running = status === 'running' || status === 'initializing';
  const isRunningActivity = activity.startsWith('R:');
  const runningActivityBucket = isRunningActivity ? (activity.slice(2) as AgentTimeBucket) : null;
  const lastActivityAt = isRunningActivity ? '' : activity;
  const state = computeAgentState(status, requiresAttention, attentionReason);
  const parentAgent = parentKey ? { key: parentKey } : null;
  const isQuietSubtask = !!parentAgent && state !== 'permission';

  const decoded: IndexedAgent = {
    ref,
    key: ref.key,
    hostId,
    id,
    memberKey: `${hostId}:${id}`,
    workspaceKey,
    workspace: { key: workspaceKey },
    parentAgentKey: parentKey || null,
    parentAgent,
    background: bg === '1',
    title,
    status,
    requiresAttention,
    attentionReason,
    createdAt,
    lastActivityAt,
    running,
    state,
    isQuietSubtask,
    runningActivityBucket,
  };
  decodedGroupCache.set(group, decoded);
  return decoded;
}

export interface AgentIndexCollector {
  readonly query: {
    readonly where: (agent: any) => boolean;
    readonly groupBy: (agent: any) => string;
  };
  read(groups: readonly { key: string; items: readonly any[] }[]): AgentIndex;
}

const EMPTY_AGENT_INDEX: AgentIndex = {
  all: [],
  nonBackground: [],
  nonBackgroundRefs: [],
  nonBackgroundKeySet: new Set(),
  byMemberKey: new Map(),
  byKey: new Map(),
  byHost: new Map(),
  nonBackgroundByHost: new Map(),
  byWorkspace: new Map(),
  subtasksByParent: new Map(),
  alertedParents: new Set(),
  activeCandidates: [],
};

function buildAgentIndexFromList(list: readonly IndexedAgent[]): AgentIndex {
  if (!list.length) return EMPTY_AGENT_INDEX;
  const nonBackground: IndexedAgent[] = [];
  const nonBackgroundRefs: IndexedAgentRef[] = [];
  const nonBackgroundKeySet = new Set<string>();
  const byMemberKey = new Map<string, IndexedAgent>();
  const byKey = new Map<string, IndexedAgent>();
  const byHost = new Map<string, IndexedAgent[]>();
  const nonBackgroundByHost = new Map<string, IndexedAgent[]>();
  const byWorkspace = new Map<string, IndexedAgent[]>();
  const subtaskBuckets = new Map<string, IndexedAgent[]>();
  const alertedParents = new Set<string>();
  const activeCandidates: IndexedAgent[] = [];

  for (const agent of list) {
    byMemberKey.set(agent.memberKey, agent);
    byKey.set(agent.key, agent);

    let hostList = byHost.get(agent.hostId);
    if (!hostList) { hostList = []; byHost.set(agent.hostId, hostList); }
    hostList.push(agent);

    if (agent.workspaceKey) {
      let wsList = byWorkspace.get(agent.workspaceKey);
      if (!wsList) { wsList = []; byWorkspace.set(agent.workspaceKey, wsList); }
      wsList.push(agent);
    }

    if (!agent.background) {
      nonBackground.push(agent);
      nonBackgroundRefs.push(agent.ref);
      nonBackgroundKeySet.add(agent.key);

      let nbHostList = nonBackgroundByHost.get(agent.hostId);
      if (!nbHostList) { nbHostList = []; nonBackgroundByHost.set(agent.hostId, nbHostList); }
      nbHostList.push(agent);

      if (agent.parentAgentKey) {
        let subList = subtaskBuckets.get(agent.parentAgentKey);
        if (!subList) { subList = []; subtaskBuckets.set(agent.parentAgentKey, subList); }
        subList.push(agent);
        if (agent.state === 'permission' || agent.state === 'error') {
          alertedParents.add(agent.parentAgentKey);
        }
      }

      if (!agent.isQuietSubtask && (agent.state === 'running' || agent.state === 'permission' || agent.state === 'error' || agent.state === 'updated')) {
        activeCandidates.push(agent);
      }
    }
  }

  const subtasksByParent = new Map<string, readonly IndexedAgentRef[]>();
  for (const [parentKey, kids] of subtaskBuckets) {
    kids.sort(defaultLatestFirst);
    subtasksByParent.set(parentKey, kids.map(k => k.ref));
  }

  return {
    all: list,
    nonBackground,
    nonBackgroundRefs,
    nonBackgroundKeySet,
    byMemberKey,
    byKey,
    byHost,
    nonBackgroundByHost,
    byWorkspace,
    subtasksByParent,
    alertedParents,
    activeCandidates,
  };
}

/**
 * Single-group streaming collector for one top-level useAgents subscription.
 * Keeps Paseo's createCollectionQuery to a single group (O(1) group map/set work)
 * and reuses unchanged IndexedAgent entries by direct field equality with zero
 * string encoding on idle/heartbeat ticks, while surfacing status/attention/title
 * changes immediately.
 */
export function createAgentIndexCollector(): AgentIndexCollector {
  let version = 0;
  let inPass = false;
  let dirty = false;
  let prevList: IndexedAgent[] = [];
  let prevByKey = new Map<string, IndexedAgent>();
  let nextList: IndexedAgent[] = [];
  let committedVersion = '';
  let committedIndex: AgentIndex = EMPTY_AGENT_INDEX;
  let lastSnapshotVersion = '';
  let lastSnapshotList: readonly IndexedAgent[] = [];
  let passMidnightMs = 0;

  const query = {
    where(agent: any): boolean {
      const now = Date.now();
      const midnight = todayMidnightMs(now);
      if (!inPass) {
        inPass = true;
        dirty = midnight !== passMidnightMs;
        passMidnightMs = midnight;
        nextList = [];
      }
      const hostId = agent.hostId ?? '';
      const id = agent.id ?? '';
      const rawRef = agent.ref;
      const refKey = rawRef?.key ?? `${hostId}:${id}`;
      const workspaceKey = agent.workspace?.key ?? '';
      const parentKey = agent.parentAgent?.key ?? null;
      const background = !!agent.background;
      const title = agent.title ?? null;
      const status = agent.status ?? 'idle';
      const running = status === 'running' || status === 'initializing';
      const requiresAttention = !!agent.requiresAttention;
      const attentionReason = agent.attentionReason ?? null;
      const createdAt = agent.createdAt ?? '';
      const runningActivityBucket = running ? fastTimeBucket(agent.lastActivityAt, now) : null;
      const lastActivityAt = running ? '' : (agent.lastActivityAt ?? '');

      const prev = prevByKey.get(refKey);
      const idx = nextList.length;
      if (
        prev &&
        prev.hostId === hostId &&
        prev.id === id &&
        prev.workspaceKey === workspaceKey &&
        prev.parentAgentKey === parentKey &&
        prev.background === background &&
        prev.title === title &&
        prev.status === status &&
        prev.requiresAttention === requiresAttention &&
        prev.attentionReason === attentionReason &&
        prev.createdAt === createdAt &&
        prev.runningActivityBucket === runningActivityBucket &&
        prev.lastActivityAt === lastActivityAt &&
        (!rawRef || prev.ref === rawRef)
      ) {
        nextList.push(prev);
        if (prevList[idx] !== prev) dirty = true;
      } else {
        dirty = true;
        const ref: IndexedAgentRef = rawRef && typeof rawRef === 'object' && rawRef.kind === 'agent' && typeof rawRef.key === 'string'
          ? rawRef
          : { kind: 'agent', key: refKey, hostId, id };
        const state = computeAgentState(status, requiresAttention, attentionReason);
        const parentAgent = parentKey ? { key: parentKey } : null;
        nextList.push({
          ref,
          key: ref.key,
          hostId,
          id,
          memberKey: `${hostId}:${id}`,
          workspaceKey,
          workspace: { key: workspaceKey },
          parentAgentKey: parentKey,
          parentAgent,
          background,
          title,
          status,
          requiresAttention,
          attentionReason,
          createdAt,
          lastActivityAt,
          running,
          state,
          isQuietSubtask: !!parentAgent && state !== 'permission',
          runningActivityBucket,
        });
      }
      return idx === 0;
    },
    groupBy(): string {
      inPass = false;
      if (!dirty && nextList.length !== prevList.length) dirty = true;
      if (dirty) {
        version++;
        prevList = nextList;
        prevByKey = new Map();
        for (const a of prevList) prevByKey.set(a.key, a);
        lastSnapshotVersion = String(version);
        lastSnapshotList = prevList;
      }
      return lastSnapshotVersion;
    },
  };

  function read(groups: readonly { key: string; items: readonly any[] }[]): AgentIndex {
    if (!groups.length) {
      if (prevList.length) {
        prevList = [];
        prevByKey.clear();
        lastSnapshotVersion = '';
        lastSnapshotList = [];
        committedVersion = '';
        committedIndex = EMPTY_AGENT_INDEX;
      }
      return EMPTY_AGENT_INDEX;
    }
    const key = groups[0].key;
    if (key === committedVersion) return committedIndex;
    committedVersion = key;
    committedIndex = buildAgentIndexFromList(lastSnapshotList);
    return committedIndex;
  }

  return { query, read };
}

export function buildAgentIndex(groups: readonly { key: string; items: readonly any[] }[]): AgentIndex {
  const all: IndexedAgent[] = [];
  for (const group of groups) {
    const agent = decodeAgentGroup(group);
    if (agent) all.push(agent);
  }
  return buildAgentIndexFromList(all);
}

interface CompiledMatcher {
  readonly options: ConversationOptions;
  readonly searchLower: string;
  readonly noSearchAll: boolean;
  readonly memberSet: ReadonlySet<string> | null;
  readonly workspaceKeySet: ReadonlySet<string> | null;
}

function compileMatcher(options: ConversationOptions): CompiledMatcher {
  const searchLower = options.search.trim().toLocaleLowerCase();
  return {
    options,
    searchLower,
    noSearchAll: !searchLower && options.filter === 'all',
    memberSet: options.members ? new Set(options.members.map(m => `${m.hostId}:${m.agentId}`)) : null,
    workspaceKeySet: options.workspaceKeys ? new Set(options.workspaceKeys) : null,
  };
}

function matchesIndexed(agent: IndexedAgent, m: CompiledMatcher): boolean {
  if (agent.background) return false;
  if (m.noSearchAll) {
    if (m.options.parents && agent.parentAgentKey && m.options.parents.has(agent.parentAgentKey)) return false;
    if (m.options.pinned?.has(agent.memberKey)) return false;
  }
  if (m.memberSet && !m.memberSet.has(agent.memberKey)) return false;
  if (m.workspaceKeySet && (!agent.workspaceKey || !m.workspaceKeySet.has(agent.workspaceKey))) return false;
  if (m.searchLower && !(agent.title || 'Untitled conversation').toLocaleLowerCase().includes(m.searchLower)) return false;
  if (m.options.filter === 'running') return agent.running;
  if (m.options.filter === 'attention') return agent.requiresAttention;
  if (m.options.filter === 'errors') return agent.status === 'error' || agent.attentionReason === 'error';
  return true;
}

export function queryProjectBranch(index: AgentIndex, params: {
  hostId: string;
  workspaceKeys: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
  projectAgentIds?: readonly string[];
  options: ConversationOptions;
  orderIds: readonly string[];
  now?: number;
}): { agents: readonly IndexedAgentRef[]; bucketOf: ReadonlyMap<string, AgentTimeBucket>; states: readonly string[] } {
  const { hostId, workspaceKeys, excluded, projectAgentIds, options, orderIds, now } = params;
  if (!workspaceKeys.size && !projectAgentIds?.length) {
    return { agents: [], bucketOf: EMPTY_BUCKET_MAP, states: [] };
  }

  const queryHosts = new Set<string>([hostId]);
  let projectMemberKeys: Set<string> | null = null;
  if (projectAgentIds?.length) {
    projectMemberKeys = new Set<string>();
    for (const id of projectAgentIds) {
      const ref = parseMemberRef(hostId, id);
      queryHosts.add(ref.hostId);
      projectMemberKeys.add(`${ref.hostId}:${ref.agentId}`);
    }
  }

  const candidates: IndexedAgent[] = [];
  const seen = new Set<string>();
  for (const wsKey of workspaceKeys) {
    const bucket = index.byWorkspace.get(wsKey);
    if (!bucket) continue;
    for (const agent of bucket) {
      if (queryHosts.has(agent.hostId) && !excluded.has(agent.memberKey) && !seen.has(agent.key)) {
        seen.add(agent.key);
        candidates.push(agent);
      }
    }
  }
  if (projectMemberKeys) {
    for (const memberKey of projectMemberKeys) {
      const agent = index.byMemberKey.get(memberKey);
      if (agent && queryHosts.has(agent.hostId) && !seen.has(agent.key)) {
        seen.add(agent.key);
        candidates.push(agent);
      }
    }
  }

  const matcher = compileMatcher(options);
  const matched: IndexedAgent[] = [];
  const stateSet = new Set<string>();
  for (const agent of candidates) {
    if (matchesIndexed(agent, matcher)) matched.push(agent);
    if ((!matcher.memberSet || matcher.memberSet.has(agent.memberKey)) && !agent.isQuietSubtask) {
      stateSet.add(agent.state);
    }
  }

  matched.sort(conversationOrder(options, orderIds, hostId));
  const agents = matched.map(a => a.ref);

  let bucketOf: ReadonlyMap<string, AgentTimeBucket> = EMPTY_BUCKET_MAP;
  if (options.sortBy === 'activity' || options.sortBy === 'created') {
    const map = new Map<string, AgentTimeBucket>();
    const byActivity = options.sortBy === 'activity';
    for (const agent of matched) {
      const bucket = byActivity
        ? (agent.runningActivityBucket ?? fastTimeBucket(agent.lastActivityAt, now))
        : fastTimeBucket(agent.createdAt, now);
      map.set(agent.key, bucket);
    }
    bucketOf = map;
  }

  return { agents, bucketOf, states: [...stateSet] };
}

export function queryTabWorkspaceKeys(
  index: AgentIndex,
  hosts: readonly string[],
  members?: readonly { hostId: string; agentId: string }[],
): ReadonlySet<string> | null {
  if (!members) return null;
  const hostSet = new Set(hosts);
  const keys = new Set<string>();
  for (const member of members) {
    const agent = index.byMemberKey.get(`${member.hostId}:${member.agentId}`);
    if (agent && hostSet.has(agent.hostId) && agent.workspaceKey) {
      keys.add(agent.workspaceKey);
    }
  }
  return keys;
}

export function queryServerChats(index: AgentIndex, params: {
  hostId: string;
  excluded: ReadonlySet<string>;
  options: ConversationOptions;
  order: readonly string[];
}): readonly IndexedAgentRef[] {
  const { hostId, excluded, options, order } = params;
  const hostAgents = index.nonBackgroundByHost.get(hostId);
  if (!hostAgents?.length) return [];
  const matcher = compileMatcher(options);
  const matched = hostAgents.filter(agent => !excluded.has(agent.memberKey) && matchesIndexed(agent, matcher));
  matched.sort(conversationOrder(options, order));
  return matched.map(a => a.ref);
}

export function queryHostStates(index: AgentIndex, params: {
  hostId: string;
  groupMemberKeys: ReadonlySet<string>;
  members?: readonly { hostId: string; agentId: string }[];
}): readonly string[] {
  const { hostId, groupMemberKeys, members } = params;
  const allowed = members ? new Set(members.map(m => `${m.hostId}:${m.agentId}`)) : null;
  const stateSet = new Set<string>();
  const hostAgents = index.byHost.get(hostId);
  if (hostAgents) {
    for (const agent of hostAgents) {
      if ((!allowed || allowed.has(agent.memberKey)) && !agent.isQuietSubtask) {
        stateSet.add(agent.state);
      }
    }
  }
  for (const memberKey of groupMemberKeys) {
    const agent = index.byMemberKey.get(memberKey);
    if (agent && agent.hostId !== hostId && (!allowed || allowed.has(agent.memberKey)) && !agent.isQuietSubtask) {
      stateSet.add(agent.state);
    }
  }
  return [...stateSet];
}

export function queryFolderAgents(index: AgentIndex, params: {
  hostId: string;
  agentIds: readonly string[];
  options: ConversationOptions;
}): readonly IndexedAgentRef[] {
  const { hostId, agentIds, options } = params;
  if (!agentIds.length) return [];
  const matcher = compileMatcher(options);
  const seen = new Set<string>();
  const matched: IndexedAgent[] = [];
  for (const id of agentIds) {
    const ref = parseMemberRef(hostId, id);
    const agent = index.byMemberKey.get(`${ref.hostId}:${ref.agentId}`);
    if (agent && !seen.has(agent.key) && matchesIndexed(agent, matcher)) {
      seen.add(agent.key);
      matched.push(agent);
    }
  }
  matched.sort(conversationOrder(options, agentIds, hostId));
  return matched.map(a => a.ref);
}

export function queryFolderStates(index: AgentIndex, params: {
  hostId: string;
  memberIds: readonly string[];
  members?: readonly { hostId: string; agentId: string }[];
}): readonly string[] {
  const { hostId, memberIds, members } = params;
  if (!memberIds.length) return [];
  const allowed = members ? new Set(members.map(m => `${m.hostId}:${m.agentId}`)) : null;
  const stateSet = new Set<string>();
  for (const id of memberIds) {
    const ref = parseMemberRef(hostId, id);
    const agent = index.byMemberKey.get(`${ref.hostId}:${ref.agentId}`);
    if (agent && (!allowed || allowed.has(agent.memberKey)) && !agent.isQuietSubtask) {
      stateSet.add(agent.state);
    }
  }
  return [...stateSet];
}

export function queryExplicitProjectMembers(index: AgentIndex, params: {
  hostId: string;
  agentIds: readonly string[];
  options: ConversationOptions;
}): boolean {
  const { hostId, agentIds, options } = params;
  if (!agentIds.length) return false;
  const matcher = compileMatcher({ ...options, search: '', filter: 'all' });
  for (const id of agentIds) {
    const ref = parseMemberRef(hostId, id);
    const agent = index.byMemberKey.get(`${ref.hostId}:${ref.agentId}`);
    if (agent && matchesIndexed(agent, matcher)) return true;
  }
  return false;
}

export function queryActiveAgents(index: AgentIndex, options: ConversationOptions): readonly IndexedAgentRef[] {
  if (!index.activeCandidates.length) return [];
  const matcher = compileMatcher({ ...options, parents: undefined });
  const matched = index.activeCandidates.filter(agent => matchesIndexed(agent, matcher));
  matched.sort((a, b) => stateUrgency(a.state) - stateUrgency(b.state) || defaultLatestFirst(a, b));
  return matched.map(a => a.ref);
}

export function queryPinnedAgents(
  index: AgentIndex,
  items: readonly { hostId: string; agentId: string }[],
  options: ConversationOptions,
): readonly IndexedAgentRef[] {
  if (!items.length) return [];
  const matcher = compileMatcher({ ...options, parents: undefined, pinned: undefined });
  const seen = new Set<string>();
  const refs: IndexedAgentRef[] = [];
  for (const item of items) {
    const memberKey = `${item.hostId}:${item.agentId}`;
    if (seen.has(memberKey)) continue;
    seen.add(memberKey);
    const agent = index.byMemberKey.get(memberKey);
    if (agent && matchesIndexed(agent, matcher)) refs.push(agent.ref);
  }
  return refs;
}

export function queryHostCounts(
  index: AgentIndex,
  tabMembers?: readonly { hostId: string; agentId: string }[],
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const allowed = tabMembers ? new Set(tabMembers.map(m => `${m.hostId}:${m.agentId}`)) : null;
  for (const agent of index.nonBackground) {
    if (allowed && !allowed.has(agent.memberKey)) continue;
    counts.set(agent.hostId, (counts.get(agent.hostId) ?? 0) + 1);
  }
  return counts;
}

export function queryFilteredManualAgents(index: AgentIndex, options: ConversationOptions): readonly IndexedAgentRef[] {
  const matcher = compileMatcher(options);
  const matched = index.nonBackground.filter(agent => matchesIndexed(agent, matcher));
  matched.sort(conversationOrder(options));
  return matched.map(a => a.ref);
}
