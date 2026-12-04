const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function loadTs(relPath, imports = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(
    fs.readFileSync(require.resolve(relPath), 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText;
  new Function('require', 'exports', code)(name => {
    assert.ok(name in imports, `Unexpected import: ${name}`);
    return imports[name];
  }, mod.exports);
  return mod.exports;
}

const conv = loadTs('../shared/conversations.ts');
const statusMod = loadTs('../shared/status.ts');
const modelMod = loadTs('../shared/model.ts');

// Mirrors @getpaseo/plugin's createCollectionQuery group reference-sharing semantics.
function createCollectionQuery() {
  let previousGroups = Object.freeze([]);
  const sameSeq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  return function project(snapshots, query = {}) {
    const items = snapshots.filter(item => (!query.hosts || query.hosts.includes(item.hostId)) && (!query.where || query.where(item)));
    const groups = new Map();
    for (const item of items) {
      const grouping = query.groupBy(item);
      const list = Array.isArray(grouping) ? grouping : [grouping];
      for (const value of list) {
        const desc = typeof value === 'string' ? { key: value } : value;
        let g = groups.get(desc.key);
        if (!g) { g = { key: desc.key, title: desc.title ?? null, color: desc.color ?? null, items: [] }; groups.set(desc.key, g); }
        g.items.push(item.ref);
      }
    }
    const oldGroups = new Map(previousGroups.map(g => [g.key, g]));
    const nextGroups = Array.from(groups.values(), g => {
      const prev = oldGroups.get(g.key);
      if (prev && prev.title === g.title && prev.color === g.color && sameSeq(prev.items, g.items)) return prev;
      return Object.freeze({ ...g, items: Object.freeze(g.items) });
    });
    if (!sameSeq(previousGroups, nextGroups)) previousGroups = Object.freeze(nextGroups);
    return previousGroups;
  };
}

const internedRefs = new Map();
function internAgentRef(hostId, id) {
  const key = JSON.stringify([hostId, id]);
  let ref = internedRefs.get(key);
  if (!ref) { ref = Object.freeze({ kind: 'agent', key, hostId, id }); internedRefs.set(key, ref); }
  return ref;
}

function makeAgent(overrides = {}) {
  const hostId = overrides.hostId ?? 'local';
  const id = overrides.id ?? 'a1';
  const ref = internAgentRef(hostId, id);
  return {
    ref,
    hostId,
    id,
    workspace: { kind: 'workspace', key: overrides.workspaceKey ?? `${hostId}:ws-1`, hostId, id: 'ws-1' },
    parentAgent: overrides.parentAgentKey ? { kind: 'agent', key: overrides.parentAgentKey, hostId, id: 'parent' } : null,
    background: overrides.background ?? false,
    title: 'title' in overrides ? overrides.title : `Chat ${id}`,
    status: overrides.status ?? 'idle',
    requiresAttention: overrides.requiresAttention ?? false,
    attentionReason: overrides.attentionReason ?? null,
    createdAt: overrides.createdAt ?? '2026-12-01T10:00:00Z',
    lastActivityAt: overrides.lastActivityAt ?? '2026-12-04T10:00:00Z',
  };
}

function indexOf(snapshots) {
  const project = createCollectionQuery();
  const collector = conv.createAgentIndexCollector();
  const groups = project(snapshots, collector.query);
  return collector.read(groups);
}

test('createAgentIndexCollector emits 1 group, keeps exact same result reference on running lastActivityAt ticks, and updates immediately on status/attention/title/delete/empty changes', () => {
  const project = createCollectionQuery();
  const collector = conv.createAgentIndexCollector();
  const todayBase = new Date();
  todayBase.setHours(12, 0, 0, 0);
  const t1 = new Date(todayBase.getTime() + 1000).toISOString();
  const t2 = new Date(todayBase.getTime() + 5000).toISOString();

  const idle = makeAgent({ id: 'idle-1', status: 'idle', lastActivityAt: '2026-12-01T08:00:00Z' });
  const running1 = makeAgent({ id: 'run-1', status: 'running', lastActivityAt: t1 });
  const res1 = project([idle, running1], collector.query);
  assert.equal(res1.length, 1, 'Collector must collapse all agents into a single group');
  assert.equal(collector.read(res1).all.length, 2);

  // Running agent ticks lastActivityAt (new snapshot objects, same calendar day, same status/title/attention)
  const idleCloned = { ...idle };
  const running2 = makeAgent({ id: 'run-1', status: 'running', lastActivityAt: t2 });
  const res2 = project([idleCloned, running2], collector.query);
  assert.strictEqual(res2, res1, 'Running heartbeat tick should not invalidate collection query result');

  // Urgent status transitions must immediately produce a new result
  const waitingPermission = makeAgent({ id: 'run-1', status: 'idle', requiresAttention: true, attentionReason: 'permission', lastActivityAt: t2 });
  const res3 = project([idle, waitingPermission], collector.query);
  assert.notStrictEqual(res3, res2);
  assert.equal(collector.read(res3).byMemberKey.get('local:run-1').state, 'permission');

  const errored = makeAgent({ id: 'run-1', status: 'error', requiresAttention: true, attentionReason: 'error', lastActivityAt: t2 });
  const res4 = project([idle, errored], collector.query);
  assert.notStrictEqual(res4, res3);
  assert.equal(collector.read(res4).byMemberKey.get('local:run-1').state, 'error');

  const retitled = makeAgent({ id: 'run-1', status: 'error', requiresAttention: true, attentionReason: 'error', title: 'Updated\x1fTitle', lastActivityAt: t2 });
  const res5 = project([idle, retitled], collector.query);
  assert.notStrictEqual(res5, res4);
  assert.equal(collector.read(res5).byMemberKey.get('local:run-1').title, 'Updated\x1fTitle');

  // Deletion and empty -> non-empty transitions
  const res6 = project([idle], collector.query);
  assert.notStrictEqual(res6, res5);
  assert.equal(collector.read(res6).all.length, 1);

  const res7 = project([], collector.query);
  assert.equal(res7.length, 0);
  assert.equal(collector.read(res7).all.length, 0);

  const res8 = project([idle], collector.query);
  assert.equal(collector.read(res8).all.length, 1);
});

test('project branch grouping, counts, time buckets, exclusions, cross-host members, and status aggregation', () => {
  const now = Date.parse('2026-12-05T14:00:00Z');
  const todayIso = '2026-12-05T12:00:00Z';
  const yesterdayIso = '2026-12-04T12:00:00Z';
  const olderIso = '2026-09-01T12:00:00Z';

  const a1 = makeAgent({ id: 'a1', workspaceKey: 'ws-p1', status: 'idle', lastActivityAt: todayIso });
  const a2 = makeAgent({ id: 'a2', workspaceKey: 'ws-p1', status: 'running', createdAt: '2026-12-05T11:00:00Z', lastActivityAt: todayIso });
  const a3Excluded = makeAgent({ id: 'a3', workspaceKey: 'ws-p1', status: 'error', lastActivityAt: yesterdayIso });
  const a4Foreign = makeAgent({ hostId: 'remote', id: 'f1', workspaceKey: 'ws-remote', status: 'idle', requiresAttention: true, attentionReason: 'permission', lastActivityAt: olderIso });
  const a5Subtask = makeAgent({ id: 'sub1', workspaceKey: 'ws-p1', parentAgentKey: a1.ref.key, status: 'error', lastActivityAt: todayIso });
  const a6Bg = makeAgent({ id: 'bg1', workspaceKey: 'ws-p1', background: true, status: 'running', lastActivityAt: todayIso });

  const idx = indexOf([a1, a2, a3Excluded, a4Foreign, a5Subtask, a6Bg]);
  const parents = new Set(idx.nonBackground.map(a => a.key));

  // Without a4Foreign explicitly added; a3 is excluded; a5 is a subtask of a1 (folded); a6 is background (hidden)
  const opts = { ...conv.defaultConversationOptions, parents };
  const branch = conv.queryProjectBranch(idx, {
    hostId: 'local',
    workspaceKeys: new Set(['ws-p1']),
    excluded: new Set(['local:a3']),
    projectAgentIds: ['host-agent:["remote","f1"]'],
    options: opts,
    orderIds: [],
    now,
  });

  // Visible count = 3 (a2 running first, then a1 today, then a4Foreign older); a3 excluded, a5 folded subtask, a6 background
  assert.deepEqual(branch.agents.map(r => `${r.hostId}:${r.id}`), ['local:a2', 'local:a1', 'remote:f1']);
  assert.equal(branch.bucketOf.get(a1.ref.key), 'today');
  assert.equal(branch.bucketOf.get(a4Foreign.ref.key), 'older');
  // Status: a2 is running, a4Foreign is permission, a5Subtask is quietSubtask (ignored), a3 is excluded
  const agg = statusMod.aggregateStates(branch.states);
  assert.equal(agg.state, 'running');
  assert.equal(agg.hasUpdates, true);

  // Subtasks & alertedParents index
  assert.deepEqual(idx.subtasksByParent.get(a1.ref.key).map(r => r.id), ['sub1']);
  assert.equal(idx.alertedParents.has(a1.ref.key), true);

  // Search reveals folded subtask directly
  const searched = conv.queryProjectBranch(idx, {
    hostId: 'local',
    workspaceKeys: new Set(['ws-p1']),
    excluded: new Set(['local:a3']),
    options: { ...opts, search: 'sub1' },
    orderIds: [],
    now,
  });
  assert.deepEqual(searched.agents.map(r => r.id), ['sub1']);
});

test('host counts, active section urgency ordering, pinned order, server chats, and folder states', () => {
  const localRun = makeAgent({ hostId: 'local', id: 'r1', status: 'running', createdAt: '2026-12-05T09:00:00Z', lastActivityAt: '2026-12-05T10:00:00Z' });
  const localPerm = makeAgent({ hostId: 'local', id: 'p1', status: 'idle', requiresAttention: true, attentionReason: 'permission', lastActivityAt: '2026-12-05T08:00:00Z' });
  const localUpdated = makeAgent({ hostId: 'local', id: 'u1', status: 'idle', requiresAttention: true, attentionReason: 'finished', lastActivityAt: '2026-12-05T11:00:00Z' });
  const remoteIdle = makeAgent({ hostId: 'remote', id: 'x1', status: 'idle', lastActivityAt: '2026-12-04T11:00:00Z' });
  const remoteBg = makeAgent({ hostId: 'remote', id: 'bg', background: true, status: 'running' });

  const idx = indexOf([localRun, localPerm, localUpdated, remoteIdle, remoteBg]);

  // Host counts exclude background helpers and respect custom tab members
  const allCounts = conv.queryHostCounts(idx);
  assert.equal(allCounts.get('local'), 3);
  assert.equal(allCounts.get('remote'), 1);
  const tabCounts = conv.queryHostCounts(idx, [{ hostId: 'local', agentId: 'r1' }, { hostId: 'remote', agentId: 'x1' }]);
  assert.equal(tabCounts.get('local'), 1);
  assert.equal(tabCounts.get('remote'), 1);

  // Active section: permission/error (0) -> updated (1) -> running (2)
  const active = conv.queryActiveAgents(idx, conv.defaultConversationOptions);
  assert.deepEqual(active.map(r => r.id), ['p1', 'u1', 'r1']);

  // Pinned section preserves explicit pin order even when pinned is set in options
  const pinnedItems = [{ hostId: 'remote', agentId: 'x1' }, { hostId: 'local', agentId: 'r1' }];
  const pinnedKeys = new Set(pinnedItems.map(i => `${i.hostId}:${i.agentId}`));
  const pinned = conv.queryPinnedAgents(idx, pinnedItems, { ...conv.defaultConversationOptions, pinned: pinnedKeys });
  assert.deepEqual(pinned.map(r => `${r.hostId}:${r.id}`), ['remote:x1', 'local:r1']);

  // Server chats exclude assigned & pinned
  const serverChats = conv.queryServerChats(idx, {
    hostId: 'local',
    excluded: new Set(['local:u1']),
    options: { ...conv.defaultConversationOptions, pinned: pinnedKeys },
    order: [],
  });
  assert.deepEqual(serverChats.map(r => r.id), ['p1']);

  // Folder agents & states support cross-host qualified IDs
  const folderAgents = conv.queryFolderAgents(idx, {
    hostId: 'local',
    agentIds: ['u1', 'host-agent:["remote","x1"]'],
    options: { ...conv.defaultConversationOptions, sortBy: 'manual' },
  });
  assert.deepEqual(folderAgents.map(r => `${r.hostId}:${r.id}`), ['local:u1', 'remote:x1']);
  const folderStates = conv.queryFolderStates(idx, {
    hostId: 'local',
    memberIds: ['p1', 'host-agent:["remote","x1"]'],
  });
  assert.deepEqual(statusMod.aggregateStates(folderStates), { state: 'permission', hasUpdates: true });
});

test('AutomaticTree branches make zero useAgents and zero useWorkspaces calls when agentIndex and projects are supplied', () => {
  let agentCalls = 0;
  let workspaceCalls = 0;
  const jsx = (type, props) => ({ type, props: props || {} });
  const a1 = makeAgent({ hostId: 'local', id: 'a1', workspaceKey: 'w-1', status: 'running', lastActivityAt: '2026-12-05T10:00:00Z' });
  const a2 = makeAgent({ hostId: 'local', id: 'a2', workspaceKey: 'w-2', status: 'idle', lastActivityAt: '2026-12-04T10:00:00Z' });
  const idx = indexOf([a1, a2]);
  const projects = [
    { key: 'p-1', title: 'Project 1', items: [{ kind: 'workspace', key: 'w-1', hostId: 'local', id: 'w1' }] },
    { key: 'p-2', title: 'Project 2', items: [{ kind: 'workspace', key: 'w-2', hostId: 'local', id: 'w2' }] },
  ];
  const projectsByKey = new Map(projects.map(p => [p.key, p]));
  const ctxValue = {
    options: conv.defaultConversationOptions,
    agentIndex: idx,
    projects,
    projectsByKey,
    foldersForHost: () => [],
    unfiledOrder: () => [],
  };

  let cursor = 0;
  const states = [];
  const react = {
    useState(initial) { const i = cursor++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], v => { states[i] = typeof v === 'function' ? v(states[i]) : v; }]; },
    useRef(val) { const i = cursor++; if (!(i in states)) states[i] = { current: val }; return states[i]; },
    useEffect() {},
  };

  const mod = { exports: {} };
  const code = ts.transpileModule(
    fs.readFileSync(require.resolve('../client/automatic-tree.tsx'), 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText + '\nexports.ProjectBranch=ProjectBranch;exports.Projects=Projects;exports.HostBranch=HostBranch;exports.ServerChats=ServerChats;exports.FolderBranch=FolderBranch;exports.FolderConversations=FolderConversations;exports.PlacedProject=PlacedProject;';

  const imports = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Platform: { OS: 'web' }, View: 'View', Text: 'Text', Image: 'Image', Modal: 'Modal', ScrollView: 'ScrollView', Pressable: 'NativePressable' },
    '@getpaseo/plugin/client/ui': { TextInput: 'TextInput' },
    '@getpaseo/plugin/client': {
      useSettings: () => ({ status: 'ready', values: { projects: {} }, revision: '1' }),
      useAgents: () => { agentCalls++; return []; },
      useWorkspaces: () => { workspaceCalls++; return []; },
      useWorkspace: ref => ({ project: { key: ref.key === 'w-1' ? 'p-1' : 'p-2' }, projectDisplayName: ref.key === 'w-1' ? 'Project 1' : 'Project 2', projectRootPath: '/p' }),
    },
    './i18n': { t: (s, ...a) => s.replace(/\{(\d)\}/g, (_, i) => String(a[i])) },
    './view-state': { useViewState: () => null, useBranchOpen: () => [true, () => {}] },
    '../shared/identity': { projectTile: () => ({ color: '#368080', letter: 'P' }) },
    './folder-add': { FolderAdd: 'FolderAdd' },
    './web': { isSidebarDragging: () => false, touchMenu: () => false },
    './folder-drag': { DragFolderRow: 'DragFolderRow', FolderDropTarget: 'FolderDropTarget' },
    './touch-drag': { useTouchDrag: () => null },
    './steady': { useSteadyList: l => l },
    '../shared/activity': { timeBucket: () => 'today' },
    '../shared/status': statusMod,
    './drag-and-drop': { ConversationDropTarget: 'ConversationDropTarget' },
    './conversation-view': { ConversationViewContext: { Provider: 'Provider' }, useConversationView: () => ctxValue },
    '../shared/conversations': conv,
    './context-menu': { ContextMenu: 'ContextMenu' },
    '../shared/model': modelMod,
    './image-picker': { pickIconImage: async () => null },
    './visuals': { FeedbackPressable: 'Pressable', Glyph: 'Glyph', Reveal: 'Reveal', Disclosure: 'Disclosure', StatusMark: 'StatusMark', EntryReveal: 'EntryReveal', ActionRow: 'ActionRow', BranchIcon: 'BranchIcon', FolderArrival: 'FolderArrival' },
    '../shared/settings': { projectAppearance: {} },
  };
  new Function('require', 'exports', code)(n => { assert.ok(n in imports, n); return imports[n]; }, mod.exports);

  const view = { theme: { colors: {} }, layout: { compact: false, platform: 'web' }, active: { agent: null }, navigation: { openProject() {} } };
  const row = ref => jsx('Row', { id: ref.id });

  cursor = 0; states.length = 0;
  const projectsNode = mod.exports.Projects({ hosts: ['local'], view, row });
  assert.equal(projectsNode.props.children.length, 2);

  cursor = 0; states.length = 0;
  const branch1 = mod.exports.ProjectBranch({ reference: projects[0].items[0], workspaceKeys: new Set(['w-1']), view, row });
  const branchEl = branch1.props.children[0];
  assert.equal(branchEl.props.count, 1);
  assert.equal(branchEl.props.state, 'running');

  cursor = 0; states.length = 0;
  mod.exports.HostBranch({ host: { serverId: 'local', label: 'Local', status: 'online' }, mode: 'server-project', view, row, createFolder: async () => true, groups: [] });

  cursor = 0; states.length = 0;
  mod.exports.ServerChats({ hostId: 'local', view, row });

  cursor = 0; states.length = 0;
  mod.exports.FolderBranch({ group: { id: 'f1', name: 'F', agentIds: ['a1'] }, groups: [], hostId: 'local', view, row });

  cursor = 0; states.length = 0;
  mod.exports.FolderConversations({ group: { id: 'f1', name: 'F', agentIds: ['a1'] }, hostId: 'local', row });

  cursor = 0; states.length = 0;
  mod.exports.PlacedProject({ group: { id: 'pp', name: 'P1', projectKey: 'p-1', agentIds: [] }, groups: [], hostId: 'local', view, row });

  assert.equal(agentCalls, 0, 'Indexed AutomaticTree branches must not subscribe to useAgents');
  assert.equal(workspaceCalls, 0, 'Indexed Projects/PlacedProject must not subscribe to useWorkspaces');
});

test('SidebarTabsView makes zero useAgents calls while member picker dialog is closed', () => {
  let agentCalls = 0;
  const jsx = (type, props) => ({ type, props: props || {} });
  let cursor = 0;
  const states = [];
  const react = {
    useState(initial) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], v => { states[i] = typeof v === 'function' ? v(states[i]) : v; }]; },
    useRef(val) { const i = cursor++; if (!(i in states)) states[i] = { current: val }; return states[i]; },
    useEffect() {},
  };
  const tabsModel = loadTs('../shared/sidebar-tabs.ts', { './model': modelMod });
  const mod = loadTs('../client/sidebar-tabs.tsx', {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Animated: { View: 'AnimatedView' }, Modal: 'Modal', Platform: { OS: 'web' }, ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    '@getpaseo/plugin/client/ui': { TextInput: 'TextInput' },
    '@getpaseo/plugin/client': {
      useSettings: () => ({ status: 'ready', revision: '1', values: { enabled: true, activeId: 'all', tabs: [] } }),
      useRpc: () => async () => ({ hostId: 'local' }),
      useAgents: () => { agentCalls++; return []; },
      useHosts: () => [],
      useAgent: () => null,
    },
    '../shared/settings': { sidebarTabs: {} },
    '../shared/host-context': { hostContext: {} },
    '../shared/model': modelMod,
    '../shared/sidebar-tabs': tabsModel,
    './dropdown-menu': { DropdownMenu: 'DropdownMenu' },
    './visuals': { FeedbackPressable: 'Pressable', Glyph: 'Glyph', useMotion: v => v },
    './i18n': { t: s => s },
    './view-state': { useViewState: () => null },
  });

  mod.SidebarTabsView({ view: { theme: { colors: {} }, layout: { compact: false } }, children: () => jsx('Content', {}) });
  assert.equal(agentCalls, 0, 'SidebarTabsView should not call useAgents when member dialog is closed');
});
