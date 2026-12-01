const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, imports) {
  const code = ts.transpileModule(fs.readFileSync(require.resolve(file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'exports', code)(name => { assert.ok(name in imports, name); return imports[name]; }, mod.exports);
  return mod.exports;
}
// Hooks run in order; an effect reruns when a dependency changes, or every render without dependencies.
function hooks() {
  let cursor = 0; const slots = []; const pending = [];
  const react = {
    useEffect(fn, deps) { const i = cursor++; const slot = slots[i]; if (!slot || !deps || deps.some((dep, index) => dep !== slot.deps[index])) { slots[i] = { deps }; pending.push(fn); } },
    useSyncExternalStore: (subscribe, get) => get(),
  };
  return { react, run(render) { cursor = 0; const out = render(); pending.splice(0).forEach(fn => fn()); return out; } };
}
const loadSide = (react, width = 640, height = 960) => load('../client/right-hand.ts', { react, 'react-native': { useWindowDimensions: () => ({ width, height }) } });
const loadPanel = (side, { width = 640, height = 960, paseo = {}, workspaces = () => [], agents = () => [] } = {}) => load('../client/explorer-panel.tsx', {
  '@getpaseo/plugin/client': { usePaseo: () => paseo, useWorkspaces: workspaces, useAgents: agents },
  './sidebar': { SidebarWithTabs: 'SidebarWithTabs' }, './right-hand': side, 'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
  'react-native': { View: 'View', useWindowDimensions: () => ({ width, height }) },
}).FoldersPanel;
const sidebarOf = tree => tree.type === 'View' ? tree.props.children : tree;
const tablet = { compact: false, platform: 'android' };
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: `${hostId}:${id}` });

test('a portrait small tablet in the app lists on the right; landscape, phones and browsers keep the sidebar', () => {
  const { defaultSide } = loadSide(hooks().react);
  assert.equal(defaultSide(tablet, 640, 960), 'right');
  assert.equal(defaultSide({ compact: false, platform: 'ios' }, 744, 1133), 'right');
  assert.equal(defaultSide(tablet, 960, 640), 'left');
  assert.equal(defaultSide({ compact: true, platform: 'android' }, 400, 860), 'left');
  assert.equal(defaultSide({ compact: false, platform: 'web' }, 640, 960), 'left');
  // A phone turned sideways is wide enough to leave compact layout, but it is still a phone.
  assert.equal(defaultSide({ compact: false, platform: 'ios' }, 667, 375), 'left');
});

test('a phone, a compact window or a device whose setting has not loaded never opens Explorer', () => {
  for (const [layout, width, height, saved] of [[{ compact: false, platform: 'ios' }, 667, 375, 'right'], [{ compact: true, platform: 'android' }, 500, 960, 'right'], [tablet, 640, 960, undefined]]) {
    const h = hooks(); const side = loadSide(h.react, width, height);
    const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
    const view = { layout, active: { workspace: ref('workspace', 'local', 'w1'), agent: null } };
    const result = h.run(() => side.useListSide(view, saved, () => {}, 'local'));
    if (saved) { assert.equal(result.choosable, false); result.setSide('right'); }
    assert.deepEqual(opened, [], JSON.stringify([layout, width, saved]));
    side.setPanelClient(null);
  }
});

test('Paseo refusing to open the tab leaves the list working', () => {
  const h = hooks(); const side = loadSide(h.react);
  side.setPanelClient({ openPanel() { throw new Error('Explorer is unavailable'); } });
  const warn = console.warn; console.warn = () => {};
  try { h.run(() => side.useListSide({ layout: tablet, active: { workspace: ref('workspace', 'local', 'w1'), agent: null } }, null, () => {}, 'local')); }
  finally { console.warn = warn; side.setPanelClient(null); }
});

test('the docked list keeps the Explorer tab open in each workspace reached and shares the open conversation', () => {
  const h = hooks(); const side = loadSide(h.react);
  const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
  const saved = [];
  let view = { layout: tablet, active: { workspace: ref('workspace', 'local', 'w1'), agent: ref('agent', 'local', 'a1') } };
  const use = () => side.useListSide(view, null, value => saved.push(value), 'local');
  const result = h.run(use);
  assert.equal(result.side, 'right'); assert.equal(result.choosable, true);
  assert.deepEqual(opened, [['folders', { workspaceId: 'w1', location: 'explorer' }]]);
  assert.equal(side.useSharedActive().agent.id, 'a1');
  h.run(use); assert.equal(opened.length, 1, 'the same workspace is not reopened on every render');
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w2'), agent: ref('agent', 'local', 'a2') } };
  h.run(use); assert.deepEqual(opened[1], ['folders', { workspaceId: 'w2', location: 'explorer' }]);
  // Another host's workspace belongs to that host's installation.
  view = { ...view, active: { workspace: ref('workspace', 'remote', 'w3'), agent: null } };
  h.run(use); assert.equal(opened.length, 2);
  side.setPanelClient(null);
});

test('the Explorer copy never reopens itself, and choosing a side saves it for this device', () => {
  const h = hooks(); const side = loadSide(h.react);
  const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
  const saved = [];
  const view = { layout: tablet, placement: 'explorer', active: { workspace: ref('workspace', 'local', 'w1'), agent: null } };
  const result = h.run(() => side.useListSide(view, 'left', value => saved.push(value), 'local'));
  assert.equal(result.side, 'left'); assert.deepEqual(opened, []);
  result.setSide('right');
  assert.deepEqual(saved, ['right']); assert.deepEqual(opened, [['folders', { workspaceId: 'w1', location: 'explorer' }]]);
  side.setPanelClient(null);
});

test('the Explorer panel opens conversations through Paseo and keeps the list beside them', () => {
  const h = hooks(); const side = loadSide(h.react);
  const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
  const calls = [];
  const paseo = { projects: { ref: project => ({ open: () => calls.push(['project', project.id]) }) }, terminals: { ref: terminal => ({ focus: () => calls.push(['terminal', terminal.id]) }) } };
  const here = ref('workspace', 'local', 'w1');
  const FoldersPanel = loadPanel(side, {
    paseo,
    workspaces: query => [here].filter(item => query.where({ ref: item })),
    agents: () => [{ key: 'w2', items: [ref('agent', 'local', 'a2')] }],
  });
  const navigation = { openAgent: input => calls.push(['agent', input]), openWorkspace: input => calls.push(['workspace', input]) };
  side.publishActive({ workspace: null, agent: null });
  const tree = FoldersPanel({ theme: {}, layout: tablet, host: { id: 'local', label: 'Desk' }, workspaceId: 'w1', navigation });
  const sidebar = sidebarOf(tree);
  assert.equal(sidebar.props.placement, 'explorer');
  assert.equal(sidebar.props.active.workspace, here, 'with no docked list, the panel marks its own workspace');
  sidebar.props.navigation.openAgent(ref('agent', 'local', 'a2'));
  assert.deepEqual(calls[0], ['agent', { agentId: 'a2', serverId: 'local' }]);
  assert.deepEqual(opened, [['folders', { workspaceId: 'w2', location: 'explorer' }]]);
  sidebar.props.navigation.openProject(ref('project', 'local', 'p1'));
  sidebar.props.navigation.openTerminal(ref('terminal', 'local', 't1'));
  assert.deepEqual(calls.slice(1), [['project', 'p1'], ['terminal', 't1']]);
  side.setPanelClient(null);
});

test('on a phone or a desktop the Explorer copy opens conversations without reopening Explorer over them', () => {
  for (const [layout, width, height] of [[{ compact: true, platform: 'ios' }, 390, 844], [{ compact: false, platform: 'web' }, 1440, 900]]) {
    const h = hooks(); const side = loadSide(h.react, width, height);
    const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
    const here = ref('workspace', 'local', 'w1'); const calls = [];
    const FoldersPanel = loadPanel(side, {
      width, height,
      workspaces: () => [here],
      agents: () => [{ key: 'w2', items: [ref('agent', 'local', 'a2')] }],
    });
    const navCalls = [];
    const rawNav = { openAgent: r => navCalls.push(r.id), openWorkspace: r => navCalls.push(r.id), openTerminal() {}, openProject() {} };
    const docked = h.run(() => side.useListSide({ layout, active: { workspace: here, agent: null } }, 'right', () => {}, 'local'));
    const wrapped = docked.wrap ? docked.wrap(rawNav) : rawNav;
    assert.equal(wrapped, rawNav, 'compact and web layouts leave navigation unwrapped');
    const tree = FoldersPanel({ theme: {}, layout, host: { id: 'local', label: 'Desk' }, workspaceId: 'w1', navigation: { openAgent: input => calls.push(input), openWorkspace: input => calls.push(input) } });
    tree.props.onLayout?.({ nativeEvent: { layout: { width: 280, height: 800 } } });
    const sidebar = sidebarOf(tree);
    sidebar.props.navigation.openAgent(ref('agent', 'local', 'a2'));
    sidebar.props.navigation.openWorkspace(ref('workspace', 'local', 'w2'));
    assert.equal(calls.length, 2); assert.deepEqual(opened, [], JSON.stringify(layout));
    side.setPanelClient(null);
  }
});

test('navigating from the docked left list pauses Explorer auto-opening across subsequent workspace switches', () => {
  const h = hooks(); const side = loadSide(h.react);
  const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
  const saves = [];
  const navigated = [];
  const rawNav = {
    openAgent: target => navigated.push(['agent', target.id]),
    openWorkspace: target => navigated.push(['workspace', target.id]),
    openTerminal() {},
    openProject() {},
  };
  let view = { layout: tablet, active: { workspace: ref('workspace', 'local', 'w1'), agent: ref('agent', 'local', 'a1') } };
  const use = () => side.useListSide(view, null, value => saves.push(value), 'local');

  // Initial workspace opens Explorer.
  const first = h.run(use);
  assert.deepEqual(opened, [['folders', { workspaceId: 'w1', location: 'explorer' }]]);

  // User closed Explorer (revealing the docked left list) and tapped a conversation in w2.
  const nav = first.wrap ? first.wrap(rawNav) : rawNav;
  nav.openAgent(ref('agent', 'local', 'a2'));
  assert.deepEqual(navigated, [['agent', 'a2']]);
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w2'), agent: ref('agent', 'local', 'a2') } };
  h.run(use);
  assert.equal(opened.length, 1, 'opening a conversation from the left list must not reopen Explorer');
  assert.deepEqual(saves, [], 'pausing stays in memory and does not overwrite the saved side setting');

  // Later workspace change (e.g. notification or next unread) also stays paused.
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w3'), agent: null } };
  h.run(use);
  assert.equal(opened.length, 1, 'notification-driven workspace switch must not reopen Explorer while paused');
  side.setPanelClient(null);
});

test('showing FoldersPanel via onLayout resumes following on subsequent workspace switches', () => {
  const h = hooks(); const side = loadSide(h.react);
  const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
  const rawNav = { openAgent() {}, openWorkspace() {}, openTerminal() {}, openProject() {} };
  let view = { layout: tablet, active: { workspace: ref('workspace', 'local', 'w1'), agent: null } };
  const use = () => side.useListSide(view, 'right', () => {}, 'local');

  const first = h.run(use);
  assert.equal(opened.length, 1);

  // Pause via docked left list navigation (openWorkspace also pauses).
  (first.wrap ? first.wrap(rawNav) : rawNav).openWorkspace(ref('workspace', 'local', 'w2'));
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w2'), agent: null } };
  h.run(use);
  assert.equal(opened.length, 1);

  // Zero-size layout does not resume; positive-size layout on a tablet resumes following.
  const FoldersPanel = loadPanel(side);
  const tree = FoldersPanel({ theme: {}, layout: tablet, host: { id: 'local', label: 'Desk' }, workspaceId: 'w2', navigation: { openAgent() {}, openWorkspace() {} } });
  tree.props.onLayout?.({ nativeEvent: { layout: { width: 0, height: 0 } } });
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w3'), agent: null } };
  h.run(use);
  assert.equal(opened.length, 1);

  tree.props.onLayout?.({ nativeEvent: { layout: { width: 280, height: 900 } } });
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w4'), agent: null } };
  h.run(use);
  assert.deepEqual(opened[1], ['folders', { workspaceId: 'w4', location: 'explorer' }]);
  side.setPanelClient(null);
});

test('choosing Right in the menu while paused opens Explorer immediately and resumes following', () => {
  const h = hooks(); const side = loadSide(h.react);
  const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
  const saves = [];
  const rawNav = { openAgent() {}, openWorkspace() {}, openTerminal() {}, openProject() {} };
  let view = { layout: tablet, active: { workspace: ref('workspace', 'local', 'w1'), agent: null } };
  const use = () => side.useListSide(view, 'right', value => saves.push(value), 'local');

  const first = h.run(use);
  (first.wrap ? first.wrap(rawNav) : rawNav).openAgent(ref('agent', 'local', 'a2'));
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w2'), agent: null } };
  const second = h.run(use);
  assert.equal(opened.length, 1);

  second.setSide('right');
  assert.deepEqual(saves, ['right']);
  assert.deepEqual(opened[1], ['folders', { workspaceId: 'w2', location: 'explorer' }]);

  view = { ...view, active: { workspace: ref('workspace', 'local', 'w3'), agent: null } };
  h.run(use);
  assert.deepEqual(opened[2], ['folders', { workspaceId: 'w3', location: 'explorer' }]);
  side.setPanelClient(null);
});

test('tapping a conversation inside FoldersPanel still opens Explorer on the destination workspace even while paused', () => {
  const h = hooks(); const side = loadSide(h.react);
  const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
  const rawNav = { openAgent() {}, openWorkspace() {}, openTerminal() {}, openProject() {} };
  let view = { layout: tablet, active: { workspace: ref('workspace', 'local', 'w1'), agent: null } };
  const use = () => side.useListSide(view, 'right', () => {}, 'local');

  const first = h.run(use);
  (first.wrap ? first.wrap(rawNav) : rawNav).openAgent(ref('agent', 'local', 'a2'));
  view = { ...view, active: { workspace: ref('workspace', 'local', 'w2'), agent: null } };
  h.run(use);
  assert.equal(opened.length, 1);

  const calls = [];
  const FoldersPanel = loadPanel(side, {
    workspaces: () => [ref('workspace', 'local', 'w2')],
    agents: () => [{ key: 'w3', items: [ref('agent', 'local', 'a3')] }],
  });
  const tree = FoldersPanel({ theme: {}, layout: tablet, host: { id: 'local', label: 'Desk' }, workspaceId: 'w2', navigation: { openAgent: input => calls.push(input), openWorkspace: input => calls.push(input) } });
  sidebarOf(tree).props.navigation.openAgent(ref('agent', 'local', 'a3'));
  assert.deepEqual(calls, [{ agentId: 'a3', serverId: 'local' }]);
  assert.deepEqual(opened[1], ['folders', { workspaceId: 'w3', location: 'explorer' }]);
  side.setPanelClient(null);
});
