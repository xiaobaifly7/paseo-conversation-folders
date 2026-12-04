/** Pure immutable operations. No agent or workspace is modified or deleted. */
export interface Group { id: string; parentId?: string; topLevel?: boolean; projectKey?: string; name: string; agentIds: string[] }
export interface FolderAssignment { hostId: string; agentId: string; folderHostId: string; groupId: string | null; beforeId?: string; beforeHostId?: string }
export interface Organization { assignments?: FolderAssignment[]; mode: 'folders' | 'dividers'; groups: Group[]; ungroupedOrder: string[] }
export function moveAgent(state: Organization, agentId: string, groupId: string | null, beforeId?: string): Organization {
  if (beforeId === agentId) return state;
  if (groupId !== null && !state.groups.some(g => g.id === groupId)) return state;
  const next = { ...state, groups: state.groups.map(g => ({ ...g, agentIds: g.agentIds.filter(id => id !== agentId) })), ungroupedOrder: state.ungroupedOrder.filter(id => id !== agentId) };
  const target = groupId === null ? next.ungroupedOrder : next.groups.find(g => g.id === groupId)!.agentIds;
  const index = beforeId ? target.indexOf(beforeId) : -1;
  target.splice(index < 0 ? target.length : index, 0, agentId);
  return next;
}
export function moveGroup(state: Organization, sourceId: string, beforeId: string): Organization {
  if (sourceId === beforeId) return state;
  const source = state.groups.find(g => g.id === sourceId);
  if (!source || !state.groups.some(g => g.id === beforeId)) return state;
  const groups = state.groups.filter(g => g.id !== sourceId);
  groups.splice(groups.findIndex(g => g.id === beforeId), 0, source);
  return { ...state, groups };
}
export function removeGroup(state: Organization, id: string): Organization {
  const group = state.groups.find(g => g.id === id);
  if (!group) return state;
  const groups = state.groups.filter(g => g.id !== id).map(g => {
    if (g.parentId !== id) return g;
    const { parentId: _parentId, ...promoted } = g;
    // A child promoted from a root-level folder stays beside the hosts.
    return group.topLevel ? { ...promoted, topLevel: true } : promoted;
  });
  return { ...state, groups, ungroupedOrder: [...state.ungroupedOrder, ...group.agentIds.filter(id => !state.ungroupedOrder.includes(id))] };
}
export function orderedIds(ids: string[], order: string[]): string[] {
  const available = new Set(ids);
  return [...new Set([...order.filter(id => available.has(id)), ...ids])];
}

/** Legacy IDs belong to the folder owner; cross-host IDs carry an explicit host. */
export function memberId(ownerHost: string, hostId: string, agentId: string): string {
  return ownerHost === hostId ? agentId : `host-agent:${JSON.stringify([hostId, agentId])}`;
}
export function memberRef(ownerHost: string, value: string): { hostId: string; agentId: string } {
  if (value.startsWith('host-agent:')) {
    try { const pair = JSON.parse(value.slice(11)); if (Array.isArray(pair) && pair.length === 2 && pair.every(part => typeof part === 'string')) return { hostId: pair[0], agentId: pair[1] }; } catch { /* retain an old literal ID */ }
  }
  return { hostId: ownerHost, agentId: value };
}
export function containsMember(ids: readonly string[], ownerHost: string, hostId: string, agentId: string): boolean {
  return ids.some(value => { const member = memberRef(ownerHost, value); return member.hostId === hostId && member.agentId === agentId; });
}
export function memberKeySet(ids: readonly string[], ownerHost: string): Set<string> {
  const keys = new Set<string>();
  for (const value of ids) {
    const member = memberRef(ownerHost, value);
    keys.add(`${member.hostId}:${member.agentId}`);
  }
  return keys;
}

/** One installation stores cross-host organization overrides, without touching agents. */
export function applyAssignments(state: Organization, folderHostId: string, assignments: readonly FolderAssignment[]): Organization {
  let next = state;
  for (const assignment of assignments) {
    const value = memberId(folderHostId, assignment.hostId, assignment.agentId);
    const validTarget = assignment.groupId === null || (assignment.folderHostId === folderHostId && state.groups.some(group => group.id === assignment.groupId));
    // Overrides referencing a deleted destination are ignored, restoring original membership.
    if (!validTarget && assignment.folderHostId === folderHostId) continue;
    next = { ...next, groups: next.groups.map(group => ({ ...group, agentIds: group.agentIds.filter(id => id !== value) })), ungroupedOrder: next.ungroupedOrder.filter(id => id !== value) };
    if (assignment.folderHostId !== folderHostId) continue;
    next = moveAgent(next, value, assignment.groupId, assignment.beforeId ? memberId(folderHostId, assignment.beforeHostId ?? folderHostId, assignment.beforeId) : undefined);
  }
  return next;
}


export interface GroupPlacement { parentId: string | null; topLevel?: boolean; siblingId?: string; position?: 'before' | 'after' }
export function canRelocateGroup(groups: readonly Group[], sourceId: string, destination: GroupPlacement): boolean {
  const source = groups.find(group => group.id === sourceId);
  if (!source || destination.parentId === sourceId || destination.siblingId === sourceId) return false;
  const parent = destination.parentId === null ? null : groups.find(group => group.id === destination.parentId);
  if (destination.parentId !== null && (!parent || parent.parentId || groups.some(group => group.parentId === sourceId))) return false;
  if (destination.siblingId) {
    const sibling = groups.find(group => group.id === destination.siblingId);
    if (!sibling || (sibling.parentId ?? null) !== destination.parentId) return false;
  }
  return true;
}
export function relocateGroup(state: Organization, sourceId: string, destination: GroupPlacement): Organization {
  if (!canRelocateGroup(state.groups, sourceId, destination)) return state;
  const source = state.groups.find(group => group.id === sourceId)!;
  const { parentId: _parent, topLevel: _root, ...folder } = source;
  const moved = { ...folder, ...(destination.parentId !== null ? { parentId: destination.parentId } : destination.topLevel ? { topLevel: true } : {}) };
  const groups = state.groups.filter(group => group.id !== sourceId);
  const index = destination.siblingId ? groups.findIndex(group => group.id === destination.siblingId) : -1;
  groups.splice(index < 0 ? groups.length : index + (destination.position === 'after' ? 1 : 0), 0, moved);
  return { ...state, groups };
}

/** Expand native project members for display; keep the saved organization unchanged. */
export function withProjectMembers(state: Organization, hostId: string, projects: readonly { key: string; workspaceKeys: readonly string[] }[], agents: readonly { hostId: string; id: string; workspace?: { key: string } }[], assignments: readonly FolderAssignment[]): Organization {
  if (!state.groups.some(group => group.projectKey)) return state;
  const projectWorkspaces = new Map(projects.map(project => [project.key, new Set(project.workspaceKeys)]));
  const assignedTo = new Map<string, Set<string>>();
  for (const assignment of assignments) {
    if (assignment.groupId === null) continue;
    const key = `${assignment.hostId}:${assignment.agentId}`;
    let targets = assignedTo.get(key);
    if (!targets) { targets = new Set(); assignedTo.set(key, targets); }
    targets.add(`${assignment.folderHostId}:${assignment.groupId}`);
  }
  const explicitOwners = new Map<string, Set<string>>();
  for (const group of state.groups) {
    for (const id of group.agentIds) {
      const ref = memberRef(hostId, id);
      const key = `${ref.hostId}:${ref.agentId}`;
      let owners = explicitOwners.get(key);
      if (!owners) { owners = new Set(); explicitOwners.set(key, owners); }
      owners.add(group.id);
    }
  }
  const hostAgents = agents.filter(agent => agent.hostId === hostId && agent.workspace);
  return { ...state, groups: state.groups.map(group => {
    if (!group.projectKey) return group;
    const keys = projectWorkspaces.get(group.projectKey);
    if (!keys || keys.size === 0) return group;
    const selfTarget = `${hostId}:${group.id}`;
    const seen = new Set(group.agentIds);
    const merged = [...group.agentIds];
    for (const agent of hostAgents) {
      if (!keys.has(agent.workspace!.key)) continue;
      const agentKey = `${agent.hostId}:${agent.id}`;
      const targets = assignedTo.get(agentKey);
      if (targets && (targets.size > 1 || !targets.has(selfTarget))) continue;
      const owners = explicitOwners.get(agentKey);
      if (owners && (owners.size > 1 || !owners.has(group.id))) continue;
      const id = memberId(hostId, agent.hostId, agent.id);
      if (!seen.has(id)) { seen.add(id); merged.push(id); }
    }
    return { ...group, agentIds: merged };
  }) };
}
