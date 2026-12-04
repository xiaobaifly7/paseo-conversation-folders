import { containsMember, memberRef, type Group } from './model';

export interface PickerMember { hostId: string; agentId: string }
export interface PickerBranch {
  id: string;
  title: string;
  icon: string;
  projectKey?: string;
  members: PickerMember[];
  children: PickerBranch[];
}
export interface PickerProject { key: string; title: string; hostId: string; workspaceKeys: readonly string[] }
export interface PickerAgent { hostId: string; id: string; workspace: { key: string } }

/** Mirror the active sidebar's organization; source identities never depend on display names. */
export function currentPickerTree({ mode, hosts, targetHost, groupsForHost, projects, agents }: {
  mode: 'manual' | 'server' | 'project' | 'server-project';
  hosts: readonly { serverId: string; label: string }[];
  targetHost: string;
  groupsForHost(hostId: string): readonly Group[];
  projects: readonly PickerProject[];
  agents: readonly PickerAgent[];
}): PickerBranch[] {
  const hostGroupsCache = new Map<string, readonly Group[]>();
  const groupsOf = (hostId: string) => {
    let groups = hostGroupsCache.get(hostId);
    if (!groups) { groups = groupsForHost(hostId); hostGroupsCache.set(hostId, groups); }
    return groups;
  };
  const allGroups = hosts.flatMap(host => groupsOf(host.serverId).map(group => ({ hostId: host.serverId, group })));
  const assignedKeys = new Set<string>();
  for (const { hostId, group } of allGroups) {
    for (const id of group.agentIds) {
      const ref = memberRef(hostId, id);
      assignedKeys.add(`${ref.hostId}:${ref.agentId}`);
    }
  }
  const agentKeys = new Set(agents.map(agent => `${agent.hostId}:${agent.id}`));
  const assigned = (agent: PickerAgent) => assignedKeys.has(`${agent.hostId}:${agent.id}`);
  const members = (items: readonly PickerAgent[]) => items.map(agent => ({ hostId: agent.hostId, agentId: agent.id }));
  const projectMembers = (project: PickerProject) => {
    const keys = new Set(project.workspaceKeys);
    return agents.filter(agent => keys.has(agent.workspace.key) && !assigned(agent));
  };
  const folder = (hostId: string, group: Group): PickerBranch => ({
    id: JSON.stringify(['folder', hostId, group.id]), title: group.name, icon: group.projectKey ? 'project' : 'folder', projectKey: group.projectKey,
    members: group.agentIds.flatMap(id => {
      const ref = memberRef(hostId, id);
      return agentKeys.has(`${ref.hostId}:${ref.agentId}`) ? [ref] : [];
    }),
    children: groupsOf(hostId).filter(child => child.parentId === group.id).map(child => folder(hostId, child)),
  });
  const nativeProjects = (hostId?: string): PickerBranch[] => projects.filter(project => (!hostId || project.hostId === hostId) && !groupsOf(project.hostId).some(group => group.projectKey === project.key)).map(project => ({
    id: JSON.stringify(['project', project.key]), title: project.title, icon: 'project', projectKey: project.key,
    members: members(projectMembers(project)), children: [],
  }));
  if (mode === 'manual') return [
    ...groupsOf(targetHost).filter(group => !group.parentId).map(group => folder(targetHost, group)),
    { id: JSON.stringify(['unfiled', targetHost]), title: 'Unfiled', icon: 'conversations', members: members(agents.filter(agent => agent.hostId === targetHost && !assigned(agent))), children: [] },
  ];
  const roots = allGroups.filter(({ group }) => !group.parentId && (group.topLevel || mode === 'project')).map(({ hostId, group }) => folder(hostId, group));
  if (mode === 'project') return [...nativeProjects(), ...roots];
  return [
    ...hosts.map(host => ({
      id: JSON.stringify(['host', host.serverId]), title: host.label, icon: 'server',
      members: mode === 'server' ? members(agents.filter(agent => agent.hostId === host.serverId && !assigned(agent))) : [],
      children: [...(mode === 'server-project' ? nativeProjects(host.serverId) : []), ...groupsOf(host.serverId).filter(group => !group.parentId && !group.topLevel).map(group => folder(host.serverId, group))],
    })),
    ...roots,
  ];
}
