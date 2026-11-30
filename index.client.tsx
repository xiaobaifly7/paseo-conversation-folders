import type { PluginClientContext } from '@getpaseo/plugin/client';
import { SidebarWithTabs } from './client/sidebar';
import { FoldersPanel } from './client/explorer-panel';
import { PANEL_ID, setPanelClient } from './client/right-hand';
import { messages } from './client/i18n';
export default function contribute(client: PluginClientContext) {
  setPanelClient(client);
  const removeView = client.addSidebarView({ id: 'folders', title: messages.message('viewTitle'), description: messages.message('viewDescription'), Component: SidebarWithTabs });
  const removePanel = client.addWorkspacePanel({ id: PANEL_ID, title: messages.message('panelTitle'), icon: 'MessagesSquare', locations: ['explorer'], Component: FoldersPanel });
  return () => { removeView(); removePanel(); setPanelClient(null); };
}
