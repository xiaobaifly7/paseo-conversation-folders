import type { AgentRef, PluginSidebarViewProps, PluginWorkspacePanelProps, WorkspaceRef } from '@getpaseo/plugin/client';
import { useAgents, usePaseo, useWorkspaces } from '@getpaseo/plugin/client';
import { SidebarWithTabs } from './sidebar';
import { useWindowDimensions } from 'react-native';
import { isTablet, showOnRight, useSharedActive } from './right-hand';

/** The folder list in Paseo's Explorer, so a right hand holding a small tablet reaches it. */
export function FoldersPanel(panel: PluginWorkspacePanelProps) {
  const paseo = usePaseo();
  const hostId = panel.host.id;
  const { width, height } = useWindowDimensions();
  // Only a tablet keeps the list beside the conversation; a phone's Explorer is a sheet that would cover it again.
  const follow = (workspace: { hostId: string; id: string }) => { if (isTablet(panel.layout, width, height)) showOnRight(workspace, hostId); };
  const [here] = useWorkspaces({ hosts: [hostId], where: workspace => workspace.ref.id === panel.workspaceId }) as readonly WorkspaceRef[];
  const homes = useAgents({ hosts: [hostId], groupBy: agent => agent.workspaceId });
  const shared = useSharedActive();
  const active = shared.workspace ? shared : { workspace: here ?? null, agent: null };
  const homeOf = (agent: AgentRef) => homes.find(group => group.items.some(item => item.key === agent.key))?.key;
  const navigation: PluginSidebarViewProps['navigation'] = {
    openAgent(ref) {
      panel.navigation?.openAgent({ agentId: ref.id, serverId: ref.hostId });
      const workspaceId = homeOf(ref);
      if (workspaceId) follow({ hostId: ref.hostId, id: workspaceId });
    },
    openWorkspace(ref) { panel.navigation?.openWorkspace({ workspaceId: ref.id, serverId: ref.hostId }); follow(ref); },
    openProject(ref) { paseo.projects.ref(ref).open(); },
    openTerminal(ref) { paseo.terminals.ref(ref).focus(); },
  };
  return <SidebarWithTabs theme={panel.theme} layout={panel.layout} active={active} navigation={navigation} dismiss={() => {}} placement="explorer" />;
}
