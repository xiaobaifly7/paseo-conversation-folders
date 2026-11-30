const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
test('registers the sidebar view and the same list as an Explorer tab', () => {
  const source = fs.readFileSync(require.resolve('../index.client.tsx'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} }, registrations = [], removed = [];
  let panelClient = 'unset';
  const imports = { './client/i18n': { messages: { message: key => key } }, './client/sidebar': { SidebarWithTabs: 'Sidebar' }, './client/explorer-panel': { FoldersPanel: 'Panel' }, './client/right-hand': { PANEL_ID: 'folders', setPanelClient: value => { panelClient = value; } } };
  new Function('require', 'exports', code)(name => { assert.ok(name in imports, name); return imports[name]; }, mod.exports);
  const client = {
    addSidebarView: contribution => { registrations.push(contribution); return () => removed.push(`view:${contribution.id}`); },
    addWorkspacePanel: contribution => { registrations.push(contribution); return () => removed.push(`panel:${contribution.id}`); },
  };
  const cleanup = mod.exports.default(client);
  assert.equal(panelClient, client);
  assert.deepEqual(registrations.map(item => [item.id, item.Component]), [['folders', 'Sidebar'], ['folders', 'Panel']]);
  assert.deepEqual(registrations[1].locations, ['explorer']);
  assert.equal(registrations[1].title, 'panelTitle');
  cleanup();
  assert.deepEqual(removed, ['view:folders', 'panel:folders']);
  assert.equal(panelClient, null);
});
