import type { AgentRef, PluginSidebarViewProps, PluginWorkspacePanelProps, WorkspaceRef } from '@getpaseo/plugin/client';
import { useAgents, usePaseo, useWorkspaces } from '@getpaseo/plugin/client';
import { SidebarWithTabs } from './sidebar';
import { publishActive, showOnRight, useSharedActive } from './right-hand';

/** The folder list in Paseo's Explorer, so a right hand holding a small tablet reaches it. */
export function FoldersPanel(panel: PluginWorkspacePanelProps) {
  const paseo = usePaseo();
  const hostId = panel.host.id;
  const [here] = useWorkspaces({ hosts: [hostId], where: workspace => workspace.ref.id === panel.workspaceId }) as readonly WorkspaceRef[];
  const homes = useAgents({ hosts: [hostId], groupBy: agent => agent.workspaceId });
  const shared = useSharedActive();
  const active = shared.workspace ? shared : { workspace: here ?? null, agent: null };
  const homeOf = (agent: AgentRef) => homes.find(group => group.items.some(item => item.key === agent.key))?.key;
  const navigation: PluginSidebarViewProps['navigation'] = {
    openAgent(ref) {
      panel.navigation?.openAgent({ agentId: ref.id, serverId: ref.hostId });
      publishActive({ workspace: active.workspace, agent: ref });
      const workspaceId = homeOf(ref);
      if (workspaceId) showOnRight({ hostId: ref.hostId, id: workspaceId }, hostId);
    },
    openWorkspace(ref) { panel.navigation?.openWorkspace({ workspaceId: ref.id, serverId: ref.hostId }); showOnRight(ref, hostId); },
    openProject(ref) { paseo.projects.ref(ref).open(); },
    openTerminal(ref) { paseo.terminals.ref(ref).focus(); },
  };
  return <SidebarWithTabs theme={panel.theme} layout={panel.layout} active={active} navigation={navigation} dismiss={() => {}} placement="explorer" />;
}
