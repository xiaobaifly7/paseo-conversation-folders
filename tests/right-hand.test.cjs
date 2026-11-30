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
  const { FoldersPanel } = load('../client/explorer-panel.tsx', {
    '@getpaseo/plugin/client': { usePaseo: () => paseo, useWorkspaces: query => [here].filter(item => query.where({ ref: item })), useAgents: () => [{ key: 'w2', items: [ref('agent', 'local', 'a2')] }] },
    './sidebar': { SidebarWithTabs: 'SidebarWithTabs' }, './right-hand': side, 'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
    'react-native': { useWindowDimensions: () => ({ width: 640, height: 960 }) },
  });
  const navigation = { openAgent: input => calls.push(['agent', input]), openWorkspace: input => calls.push(['workspace', input]) };
  side.publishActive({ workspace: null, agent: null });
  const tree = FoldersPanel({ theme: {}, layout: tablet, host: { id: 'local', label: 'Desk' }, workspaceId: 'w1', navigation });
  assert.equal(tree.props.placement, 'explorer');
  assert.equal(tree.props.active.workspace, here, 'with no docked list, the panel marks its own workspace');
  tree.props.navigation.openAgent(ref('agent', 'local', 'a2'));
  assert.deepEqual(calls[0], ['agent', { agentId: 'a2', serverId: 'local' }]);
  assert.deepEqual(opened, [['folders', { workspaceId: 'w2', location: 'explorer' }]]);
  tree.props.navigation.openProject(ref('project', 'local', 'p1'));
  tree.props.navigation.openTerminal(ref('terminal', 'local', 't1'));
  assert.deepEqual(calls.slice(1), [['project', 'p1'], ['terminal', 't1']]);
  side.setPanelClient(null);
});

test('on a phone or a desktop the Explorer copy opens conversations without reopening Explorer over them', () => {
  for (const [layout, width, height] of [[{ compact: true, platform: 'ios' }, 390, 844], [{ compact: false, platform: 'web' }, 1440, 900]]) {
    const h = hooks(); const side = loadSide(h.react);
    const opened = []; side.setPanelClient({ openPanel: (id, options) => opened.push([id, options]) });
    const here = ref('workspace', 'local', 'w1'); const calls = [];
    const { FoldersPanel } = load('../client/explorer-panel.tsx', {
      '@getpaseo/plugin/client': { usePaseo: () => ({}), useWorkspaces: () => [here], useAgents: () => [{ key: 'w2', items: [ref('agent', 'local', 'a2')] }] },
      './sidebar': { SidebarWithTabs: 'SidebarWithTabs' }, './right-hand': side, 'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
      'react-native': { useWindowDimensions: () => ({ width, height }) },
    });
    const tree = FoldersPanel({ theme: {}, layout, host: { id: 'local', label: 'Desk' }, workspaceId: 'w1', navigation: { openAgent: input => calls.push(input), openWorkspace: input => calls.push(input) } });
    tree.props.navigation.openAgent(ref('agent', 'local', 'a2'));
    tree.props.navigation.openWorkspace(ref('workspace', 'local', 'w2'));
    assert.equal(calls.length, 2); assert.deepEqual(opened, [], JSON.stringify(layout));
    side.setPanelClient(null);
  }
});
