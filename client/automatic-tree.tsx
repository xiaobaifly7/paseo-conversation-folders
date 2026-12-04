import { FolderAdd } from './folder-add';
import { isSidebarDragging, touchMenu } from './web';
import { DragFolderRow, FolderDropTarget } from './folder-drag';
import { useTouchDrag } from './touch-drag';
import { useSteadyList } from './steady';
import { timeBucket, type TimeBucket } from '../shared/activity';
import { conversationState, aggregateStates, quietSubtask } from '../shared/status';
import { ConversationDropTarget, type ConversationDestination } from './drag-and-drop';
import { ConversationViewContext, useConversationView } from './conversation-view';
import { conversationOrder, matchesConversation, defaultConversationOptions, queryProjectBranch, queryTabWorkspaceKeys, queryServerChats, queryHostStates, queryFolderAgents, queryFolderStates, queryExplicitProjectMembers, type AgentIndex, type ConversationOptions, type ProjectGroupEntry } from '../shared/conversations';
import { ContextMenu, type MenuAction, type MenuPoint } from './context-menu';
import { memberRef, memberId, type Group } from '../shared/model';
import { pickIconImage } from './image-picker';
import { TextInput } from '@getpaseo/plugin/client/ui';
import { FeedbackPressable as Pressable, Glyph, Reveal, Disclosure, StatusMark, EntryReveal, ActionRow, BranchIcon, FolderArrival } from './visuals';
import { projectAppearance } from '../shared/settings';
import { useEffect, useRef, useState } from 'react';
import { Text, View, Image, Modal, ScrollView, Platform, Pressable as NativePressable } from 'react-native';
import { useSettings, useAgents, useWorkspaces, useWorkspace, type AgentRef, type WorkspaceRef, type PluginSidebarViewProps } from '@getpaseo/plugin/client';
import type { ReactNode } from 'react';
import { t } from './i18n';
import { useBranchOpen, useViewState } from './view-state';
import { projectTile } from '../shared/identity';
type FolderAction = (hostId: string, group: Group, action: 'rename' | 'child' | 'delete') => void;
function useMemoRef<T>(compute: () => T, deps: readonly unknown[]): T {
  if (typeof useRef !== 'function') return compute();
  const cache = useRef<{ deps: readonly unknown[]; value: T } | null>(null);
  if (!cache || typeof cache !== 'object') return compute();
  if (!cache.current || cache.current.deps.length !== deps.length || deps.some((dep, i) => !Object.is(dep, cache.current!.deps[i]))) {
    cache.current = { deps, value: compute() };
  }
  return cache.current.value;
}
function memberKeySet(ids: readonly string[], ownerHost: string): Set<string> {
  const keys = new Set<string>();
  for (const value of ids) {
    const member = memberRef(ownerHost, value);
    keys.add(`${member.hostId}:${member.agentId}`);
  }
  return keys;
}
function memberLookup(members?: readonly { hostId: string; agentId: string }[]): Set<string> | null {
  return members ? new Set(members.map(member => `${member.hostId}:${member.agentId}`)) : null;
}

function Branch({ stateKey, title, children, view, icon = 'project', tile, action, color, image, onEdit, editor, state, hasUpdates = false, hoverAction = false, actionOpen = false, menuActions = [], destination, folderGroup, count }: { stateKey: string; tile?: { color: string; letter: string }; count?: number; folderGroup?: Group; destination?: ConversationDestination; menuActions?: readonly MenuAction[]; hoverAction?: boolean; actionOpen?: boolean; state?: string; hasUpdates?: boolean; editor?: ReactNode; color?: string; image?: string; onEdit?: () => void; action?: ReactNode; icon?: string; title: string; children: ReactNode; view: PluginSidebarViewProps }) {
  const { options, chooseDestination } = useConversationView();
  const [open, setOpen] = useBranchOpen(stateKey);
  const [menuPoint, setMenuPoint] = useState<MenuPoint | null>(null);
  const rowRef = useRef<View>(null);
  const moreRef = useRef<View>(null);
  const c = view.theme.colors;
  const size = view.layout.compact ? 40 : 28;
  const busy = !!tile && ['running', 'initializing', 'connecting'].includes(state || '');
  const showCount = count !== undefined && options.showCounts;
  const menuBelow = (node: View | null) => node?.measureInWindow((x, y, width, height) => setMenuPoint({ x: x + width - 208, y: y + height + 4 }));
  const touch = useTouchDrag();
  const folderSource = folderGroup && destination ? { hostId: destination.hostId, groupId: folderGroup.id, ...(folderGroup.projectKey ? { project: folderGroup } : {}) } : undefined;
  const openMenu = () => { if (!isSidebarDragging(rowRef.current)) menuBelow(rowRef.current); };
  const idle = showCount || busy ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 8 }}>{busy && <StatusMark state={state!} theme={view.theme} loadingColor={options.loadingColor} loadingEffect={options.loadingEffect} />}{showCount && <Text selectable={false} style={{ color: c.foregroundMuted, fontSize: 12 }}>{count}</Text>}</View> : undefined;
  const actions = <View style={{ flexDirection: 'row', alignItems: 'center' }}>{action}<Pressable theme={view.theme} focusRef={moreRef} accessibilityRole="button" accessibilityLabel={`${t('More actions')} · ${title}`} accessibilityState={{ expanded: !!menuPoint }} onPress={() => menuBelow(moreRef.current)} style={{ width: size, height: size, borderRadius: 6, alignItems: 'center', justifyContent: 'center' }}><Glyph name="menu" color={c.foregroundMuted} /></Pressable></View>;
  const actionRow = <ActionRow theme={view.theme} active={actionOpen} compact={view.layout.compact} persistent={!hoverAction || actionOpen || !!menuPoint} action={actions} idleAction={idle}>
    <Pressable theme={view.theme} hoverBackground="transparent" {...(view.layout.platform === 'web' ? { onContextMenu: (event: { preventDefault(): void; stopPropagation(): void; clientX: number; clientY: number }) => { event.preventDefault(); event.stopPropagation(); setMenuPoint({ x: event.clientX, y: event.clientY }); } } : {})} focusRef={rowRef} onLongPress={touchMenu(view) ? () => { if (touch && folderSource) touch.lift({ kind: 'folder', value: folderSource }, title, openMenu); else openMenu(); } : undefined} {...{ onKeyDown: (event: { key: string; shiftKey: boolean; preventDefault(): void }) => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); menuBelow(rowRef.current); } } }} accessibilityRole="button" accessibilityLabel={`Toggle ${title}`} accessibilityState={{ expanded: open }} onPress={() => { if (destination && chooseDestination) chooseDestination(destination); else setOpen(!open); }} style={{ flex: 1, minWidth: 0, minHeight: view.layout.compact ? 44 : 32, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 }}>
      <Disclosure open={open} color={c.foregroundMuted} /><BranchIcon loadingColor={options.loadingColor} loadingEffect={options.loadingEffect} state={state} hasUpdates={hasUpdates} open={open} icon={icon} image={image} color={color} tile={tile} theme={view.theme} />
      <Text selectable={false} numberOfLines={1} style={{ color: c.foreground, fontSize: 14, lineHeight: 20, fontWeight: '600', flex: 1, minWidth: 0 }}>{title}</Text>
    </Pressable></ActionRow>;
  const branchRow = folderGroup && destination ? <FolderDropTarget hostId={destination.hostId} group={folderGroup} view={view} activate={() => setOpen(true)}><DragFolderRow source={folderSource!}>{actionRow}</DragFolderRow></FolderDropTarget> : icon === 'server' && destination ? <FolderDropTarget hostId={destination.hostId} root topLevel={false} view={view} activate={() => setOpen(true)}>{actionRow}</FolderDropTarget> : actionRow;
  const contents = <View style={{ marginLeft: 12, minWidth: 0 }}>{children}</View>;
  const branch = <View style={{ minWidth: 0, maxWidth: '100%', marginBottom: 4 }}>
    {destination && destination.groupId === null && !destination.projectKey ? <ConversationDropTarget destination={destination} view={view} activate={() => setOpen(true)}>{branchRow}</ConversationDropTarget> : branchRow}
    <ContextMenu anchor={menuPoint} close={() => setMenuPoint(null)} view={view} actions={[...menuActions, ...(onEdit ? [{ id: 'appearance', label: t('Name, icon & color…'), onSelect: onEdit }] : []), { id: 'toggle', label: open ? t('Collapse') : t('Expand'), onSelect: () => setOpen(!open) }]} />
    {editor}
    <Reveal open={open}>{folderGroup && destination ? <FolderDropTarget hostId={destination.hostId} group={folderGroup} insideOnly view={view} activate={() => setOpen(true)}>{contents}</FolderDropTarget> : contents}</Reveal>
  </View>;
  return destination && (destination.groupId !== null || destination.projectKey) ? <ConversationDropTarget destination={destination} view={view} activate={() => setOpen(true)}>{branch}</ConversationDropTarget> : branch;
}
function ProjectBranch({ reference, workspaceKeys, view, row, children, excluded = new Set<string>() }: { children?: ReactNode; excluded?: Set<string>; reference: WorkspaceRef; workspaceKeys: Set<string>; view: PluginSidebarViewProps; row(ref: AgentRef, groupId: string | null, folderHostId?: string, project?: {key:string;title:string}): ReactNode }) {
  const { options, unfiledOrder, foldersForHost, agentIndex } = useConversationView();
  const workspace = useWorkspace(reference);
  const settings = useSettings(projectAppearance);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [icon, setIcon] = useState<string>('project');
  const [color, setColor] = useState('');
  const [iconPicker, setIconPicker] = useState(false);
  const [iconSearch, setIconSearch] = useState('');
  const [image, setImage] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const editorRevision = useRef<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const projectFolder = foldersForHost(reference.hostId).find(group => group.projectKey === workspace?.project.key);
  const projectAgentIds = projectFolder?.agentIds;
  const orderIds = projectAgentIds ?? unfiledOrder(reference.hostId);
  let agents: readonly AgentRef[];
  let bucketOf: ReadonlyMap<string, TimeBucket>;
  let projectStatus: { state: string; hasUpdates: boolean };
  if (agentIndex) {
    const branchData = useMemoRef(
      () => queryProjectBranch(agentIndex, { hostId: reference.hostId, workspaceKeys, excluded, projectAgentIds, options, orderIds }),
      [agentIndex, reference.hostId, workspaceKeys, excluded, projectAgentIds, options, orderIds],
    );
    agents = useSteadyList(branchData.agents as readonly AgentRef[]);
    bucketOf = branchData.bucketOf;
    projectStatus = useMemoRef(() => aggregateStates(branchData.states), [branchData.states]);
  } else {
    const projectMemberKeys = useMemoRef(() => projectAgentIds?.length ? memberKeySet(projectAgentIds, reference.hostId) : null, [projectAgentIds, reference.hostId]);
    const queryHosts = useMemoRef(() => {
      const memberHosts = projectAgentIds?.map(id => memberRef(reference.hostId, id).hostId) ?? [];
      return [...new Set([reference.hostId, ...memberHosts])];
    }, [reference.hostId, projectAgentIds]);
    const agentsQuery = useMemoRef(() => {
      const inProject = (a: { hostId: string; id: string; workspace: { key: string } }) => (workspaceKeys.has(a.workspace.key) && !excluded.has(`${a.hostId}:${a.id}`)) || !!projectMemberKeys?.has(`${a.hostId}:${a.id}`);
      return { hosts: queryHosts, where: (a: any) => inProject(a) && matchesConversation(a, options), orderBy: conversationOrder(options, orderIds, reference.hostId) };
    }, [queryHosts, workspaceKeys, excluded, projectMemberKeys, options, orderIds, reference.hostId]);
    agents = useSteadyList(useAgents(agentsQuery));
    // Time sections follow the sort field, so each section is one contiguous run of rows.
    const timeField = options.sortBy === 'activity' ? 'lastActivityAt' : options.sortBy === 'created' ? 'createdAt' : null;
    const timeGroupsQuery = useMemoRef(() => {
      if (!timeField) return { hosts: queryHosts, where: () => false, groupBy: () => 'older' as TimeBucket };
      const inProject = (a: { hostId: string; id: string; workspace: { key: string } }) => (workspaceKeys.has(a.workspace.key) && !excluded.has(`${a.hostId}:${a.id}`)) || !!projectMemberKeys?.has(`${a.hostId}:${a.id}`);
      return { hosts: queryHosts, where: (a: any) => inProject(a) && matchesConversation(a, options), groupBy: (a: any) => timeBucket(a[timeField]) };
    }, [timeField, queryHosts, workspaceKeys, excluded, projectMemberKeys, options]);
    const timeGroups = useAgents(timeGroupsQuery);
    bucketOf = useMemoRef(() => new Map(timeGroups.flatMap(group => group.items.map(item => [item.key, group.key as TimeBucket] as const))), [timeGroups]);
    const agentStatesQuery = useMemoRef(() => {
      const allowedMembers = memberLookup(options.members);
      return {
        hosts: queryHosts,
        where: (agent: any) => (!allowedMembers || allowedMembers.has(`${agent.hostId}:${agent.id}`)) && ((workspaceKeys.has(agent.workspace.key) && !excluded.has(`${agent.hostId}:${agent.id}`)) || !!projectMemberKeys?.has(`${agent.hostId}:${agent.id}`)) && !quietSubtask(agent),
        groupBy: (agent: any) => conversationState(agent),
      };
    }, [queryHosts, options.members, workspaceKeys, excluded, projectMemberKeys]);
    const agentStates = useAgents(agentStatesQuery);
    projectStatus = useMemoRef(() => aggregateStates(agentStates.map(group => group.key)), [agentStates]);
  }
  const key = workspace?.project.key;
  const appearance = settings.status === 'ready' && key ? settings.values.projects[key] : undefined;
  const title = appearance?.name || workspace?.projectDisplayName || 'Project';
  const c = view.theme.colors;
  async function save(reset = false) {
    if (pending.current || settings.status !== 'ready' || !key) return;
    if (editorRevision.current !== settings.revision) { setError('Project appearance changed on another client. Close this editor and reopen it before saving.'); return; }
    if (!reset && color.trim() && !/^#[0-9a-fA-F]{6}$/.test(color.trim())) { setError('Use a hex color such as #4F86F7, or leave blank for the theme color.'); return; }
    pending.current = true; setSaving(true); setError(null);
    try {
      const projects = { ...settings.values.projects };
      if (reset) delete projects[key]; else projects[key] = { name: name.trim(), icon, ...(color.trim() ? { color: color.trim() } : {}), ...(image ? { image } : {}) };
      if (await settings.save({ projects }, settings.revision)) setEditing(false);
      else setError('Could not save. Try again with the latest settings.');
    } catch { setError('Could not save project appearance. Try again.'); }
    finally { pending.current = false; setSaving(false); }
  }
  const edit = () => { editorRevision.current = settings.status === 'ready' ? settings.revision : undefined; setName(appearance?.name || ''); setIcon(appearance?.icon || 'project'); setColor(appearance?.color || ''); setImage(appearance?.image); setError(null); setIconPicker(false); setIconSearch(''); setEditing(true); };
  // Paseo starts a conversation by creating a workspace in the project (local or worktree).
  const newConversation = () => { if (workspace) view.navigation.openProject(workspace.project); };
  const actionSize = { width: view.layout.compact ? 40 : 28, height: view.layout.compact ? 40 : 28, borderRadius: 6, flexShrink: 0, alignItems: 'center', justifyContent: 'center' } as const;
  const stateKey = `project:${key ?? reference.key}`;
  const viewState = useViewState();
  const showAll = viewState?.showAll(stateKey) ?? false;
  const tile = workspace && !appearance?.image && (!appearance?.icon || appearance.icon === 'project') ? { ...projectTile(reference.hostId, workspace.projectRootPath, title), ...(appearance?.color ? { color: appearance.color } : {}) } : undefined;
  // Long projects show their latest conversations first, like Codex; the open one always stays visible.
  const limit = 10;
  const searching = !!options.search?.trim() || options.filter !== 'all';
  const shown = showAll || searching ? agents : agents.filter((agent, index) => index < limit || agent.key === view.active.agent?.key);
  if (searching && !agents.length && (!children || (Array.isArray(children) && !children.length))) return null;
  return <View style={{ minWidth: 0 }}>
    <Branch stateKey={stateKey} tile={tile} count={agents.length} menuActions={workspace ? [{ id: 'new', label: t('New conversation'), onSelect: newConversation }] : []} folderGroup={key ? projectFolder ?? { id: `project:${key}`, projectKey: key, name: title.slice(0, 60), agentIds: [] } : undefined} destination={key ? { hostId: reference.hostId, groupId: projectFolder?.id ?? null, projectKey: key, projectTitle: title } : undefined} title={title} hoverAction actionOpen={editing} state={projectStatus.state} hasUpdates={projectStatus.hasUpdates} icon={appearance?.icon || 'project'} color={appearance?.color} image={appearance?.image} onEdit={settings.status === 'ready' ? edit : undefined} view={view} action={<Pressable theme={view.theme} accessibilityRole="button" accessibilityLabel={`${t('New conversation')} · ${title}`} disabled={!workspace} onPress={newConversation} style={actionSize}><Glyph name="plus" size={15} color={c.foregroundMuted} /></Pressable>} editor={editing ? <Modal transparent visible animationType="fade" onRequestClose={() => { if (!saving) setEditing(false); }}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.35)' }} {...{ onKeyDown: (event: { key: string; stopPropagation(): void }) => { if (event.key === 'Escape' && !saving) { event.stopPropagation(); setEditing(false); } } }}>
      <NativePressable accessibilityLabel="Dismiss project appearance" disabled={saving} onPress={()=>setEditing(false)} style={{position:'absolute',top:0,bottom:0,left:0,right:0}} />
      <View role="dialog" accessibilityLabel="Project appearance" accessibilityViewIsModal style={{ width: '100%', maxWidth: 420, maxHeight: '90%', borderRadius: 10, backgroundColor: c.surface0, borderWidth: 1, borderColor: c.border, padding: 16 }}>
        <Text style={{ color: c.foreground, fontSize: 15, fontWeight: '600', marginBottom: 16 }}>{t('Project appearance')}</Text>
        <ScrollView keyboardShouldPersistTaps="handled">
        {editing && <View style={{ gap: 8 }}>
          <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{t('Display name')}</Text>
          <TextInput onFocus={() => setFocusedField('name')} onBlur={() => setFocusedField(null)} accessibilityLabel="Display name" value={name} onChangeText={value => setName(value.slice(0,60))} placeholder={workspace?.projectDisplayName || 'Project'} placeholderTextColor={c.foregroundMuted} editable={!saving} style={{ color: c.foreground, backgroundColor: c.surface1, borderRadius: 4, borderWidth: 1, borderColor: focusedField === 'name' ? c.accent : c.border, paddingHorizontal: 8, paddingVertical: 8, minHeight: 36, fontSize: 12, ...(Platform.OS === 'web' ? { outlineStyle: 'none' as const } : {}) } as import('react-native').TextStyle} />
          <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{t('Icon')}</Text>
          <Pressable theme={view.theme} accessibilityRole="button" accessibilityLabel="Choose project icon" disabled={saving} onPress={()=>setIconPicker(!iconPicker)} style={{minHeight:48,paddingHorizontal:12,backgroundColor:c.surface1,flexDirection:'row',alignItems:'center',gap:12,borderRadius:6}}>
            {image?<Image source={{uri:image}} style={{width:24,height:24}}/>:<Glyph name={icon} size={24} color={color||c.foregroundMuted}/>}
            <Text style={{color:c.foreground,fontSize:12,flex:1}}>{t('Choose icon')}</Text><Glyph name="chevron" color={c.foregroundMuted}/>
          </Pressable>
          {iconPicker&&<View style={{gap:8,padding:8,borderWidth:1,borderColor:c.border,borderRadius:6}}>
            <TextInput accessibilityLabel="Search icons" value={iconSearch} onChangeText={setIconSearch} placeholder={t('Search icons…')} placeholderTextColor={c.foregroundMuted} style={{color:c.foreground,padding:8,minHeight:36,backgroundColor:c.surface1}}/>
            <View style={{flexDirection:'row',flexWrap:'wrap',gap:4}}>{['project','folder','code','globe','star','book','Heart','Rocket','Briefcase','Camera','Music','Palette','Coffee','Cloud','Database','Gamepad2','GraduationCap','Lightbulb','Map','Shield','Sparkles','Terminal','Wrench','Zap'].filter(value=>value.toLowerCase().includes(iconSearch.toLowerCase())).map(value=><Pressable key={value} theme={view.theme} accessibilityRole="button" accessibilityLabel={`${value} icon`} disabled={saving} onPress={()=>{setIcon(value);setImage(undefined);setIconPicker(false)}} style={{width:40,height:40,alignItems:'center',justifyContent:'center',backgroundColor:!image&&icon===value?c.surface2:undefined,borderRadius:5}}><Glyph name={value} size={20} color={color||c.foregroundMuted}/></Pressable>)}</View>
            <Text style={{color:c.foregroundMuted,fontSize:11}}>{t('Custom emoji')}</Text>
            <TextInput accessibilityLabel="Custom emoji" value={icon.startsWith('emoji:')?icon.slice(6):''} onChangeText={value=>{setIcon(value?`emoji:${Array.from(value).slice(0,8).join('')}`:'project');setImage(undefined)}} placeholder="e.g. 🚀" placeholderTextColor={c.foregroundMuted} style={{color:c.foreground,padding:8,minHeight:40,backgroundColor:c.surface1}}/>
          </View>}
          <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{t('Icon color')}</Text>
          <TextInput onFocus={() => setFocusedField('color')} onBlur={() => setFocusedField(null)} accessibilityLabel="Icon color" value={color} onChangeText={setColor} placeholder="Theme default / #4F86F7" placeholderTextColor={c.foregroundMuted} editable={!saving} style={{ color: c.foreground, backgroundColor: c.surface1, borderRadius: 4, borderWidth: 1, borderColor: focusedField === 'color' ? c.accent : c.border, paddingHorizontal: 8, paddingVertical: 8, minHeight: 36, fontSize: 12, ...(Platform.OS === 'web' ? { outlineStyle: 'none' as const } : {}) } as import('react-native').TextStyle} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {image && <Image source={{ uri: image }} style={{ width: 24, height: 24, borderRadius: 3 }} />}
            <Pressable theme={view.theme} accessibilityRole="button" disabled={saving || view.layout.platform !== 'web'} onPress={() => { void pickIconImage().then(value => { if (value) { setImage(value); setError(null); } }).catch(reason => setError(String(reason.message))); }} style={{ minHeight: 36, justifyContent: 'center' }}><Text style={{ color: c.foreground, fontSize: 12 }}>{t('Upload image')}</Text></Pressable>
            {image && <Pressable theme={view.theme} accessibilityRole="button" disabled={saving} onPress={() => setImage(undefined)}><Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('Remove')}</Text></Pressable>}
          </View>
          <Text style={{ color: c.foregroundMuted, fontSize: 10 }}>{view.layout.platform === 'web' ? 'PNG, JPEG, WebP · up to 128 KB' : 'Upload from desktop or web'}</Text>
          {error && <Text accessibilityRole="alert" style={{ color: c.statusDanger, fontSize: 11 }}>{error}</Text>}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems:'center', gap: 8 }}>
            <Pressable theme={view.theme} accessibilityRole="button" disabled={saving} onPress={() => { void save(true); }} style={{ minHeight: 36, justifyContent: 'center' }}><Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('Restore default')}</Text></Pressable>
            <View style={{flexDirection:'row',alignItems:'center',gap:8}}><Pressable theme={view.theme} accessibilityRole="button" accessibilityLabel="Close project settings" disabled={saving} onPress={()=>setEditing(false)} style={{minHeight:36,paddingHorizontal:12,justifyContent:'center'}}><Text style={{color:c.foregroundMuted,fontSize:12}}>{t('Cancel')}</Text></Pressable><Pressable theme={view.theme} accessibilityRole="button" disabled={saving} onPress={() => { void save(); }} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 4, backgroundColor: c.surface2, justifyContent: 'center' }}><Text style={{ color: c.foreground, fontSize: 12 }}>{saving ? t('Saving…') : t('Save')}</Text></Pressable></View>
          </View>
        </View>}
      </ScrollView></View></View></Modal> : undefined}>{agents.length ? withTimeLabels(shown, bucketOf, !searching, view, agent => row(agent, projectFolder?.id ?? null, reference.hostId, key ? {key,title} : undefined)) : <Text style={{ color: c.foregroundMuted, paddingVertical: 6, paddingLeft: 32, fontSize: 12, lineHeight: 16 }}>{t('Empty')}</Text>}
      {!searching && (showAll ? agents.length > limit : agents.length > shown.length) && <Pressable theme={view.theme} accessibilityRole="button" onPress={() => viewState?.setShowAll(stateKey, !showAll)} style={{ minHeight: view.layout.compact ? 40 : 30, paddingLeft: 32, justifyContent: 'center' }}><Text selectable={false} style={{ color: c.foregroundMuted, fontSize: 13 }}>{showAll ? t('Show less') : t('Show {0} more', agents.length - shown.length)}</Text></Pressable>}{children}</Branch>
    {settings.status === 'error' && <Text style={{ color: c.statusDanger }}>{settings.error}</Text>}
  </View>;
}
const timeNames: Record<TimeBucket, string> = { today: 'Today', yesterday: 'Yesterday', week: 'Previous 7 days', month: 'Previous 30 days', older: 'Older' };
/** A small heading before each time section, shown only when the rows span more than one section. */
function withTimeLabels(rows: readonly AgentRef[], bucketOf: ReadonlyMap<string, TimeBucket>, enabled: boolean, view: PluginSidebarViewProps, row: (agent: AgentRef) => ReactNode) {
  const sectioned = enabled && new Set(rows.map(agent => bucketOf.get(agent.key))).size > 1;
  return rows.flatMap((agent, index) => {
    const bucket = bucketOf.get(agent.key);
    const heading = sectioned && bucket && (index === 0 || bucketOf.get(rows[index - 1].key) !== bucket)
      ? [<Text key={`time:${bucket}:${index}`} selectable={false} accessibilityRole="header" style={{ color: view.theme.colors.foregroundMuted, fontSize: 11, lineHeight: 16, paddingTop: index ? 8 : 2, paddingBottom: 2, paddingLeft: 10 }}>{t(timeNames[bucket])}</Text>]
      : [];
    return [...heading, row(agent)];
  });
}
function Projects({ hosts, view, row, excluded = new Set<string>() }: { excluded?: Set<string>; hosts: string[]; view: PluginSidebarViewProps; row(ref: AgentRef, groupId: string | null, folderHostId?: string, project?: {key:string;title:string}): ReactNode }) {
  const { options, foldersForHost, agentIndex, projects: allProjects } = useConversationView();
  const hostsKey = hosts.join('\0');
  const stableHosts = useMemoRef(() => hosts, [hostsKey]);
  const allowedWorkspaceKeys = useMemoRef(() => options.workspaceKeys ? new Set(options.workspaceKeys) : null, [options.workspaceKeys]);
  let projects: readonly ProjectGroupEntry[];
  if (agentIndex && allProjects) {
    const tabWorkspaceKeys = useMemoRef(() => queryTabWorkspaceKeys(agentIndex, stableHosts, options.members), [agentIndex, stableHosts, options.members]);
    const filteredProjects = useMemoRef(() => {
      const hostSet = new Set(stableHosts);
      const out: ProjectGroupEntry[] = [];
      for (const project of allProjects) {
        const items = project.items.filter(w => hostSet.has(w.hostId) && (!tabWorkspaceKeys || tabWorkspaceKeys.has(w.key)) && (!allowedWorkspaceKeys || allowedWorkspaceKeys.has(w.key)));
        if (items.length) out.push({ key: project.key, title: project.title, items });
      }
      return out;
    }, [allProjects, stableHosts, tabWorkspaceKeys, allowedWorkspaceKeys]);
    projects = useSteadyList(filteredProjects);
  } else {
    const tabWorkspacesQuery = useMemoRef(() => {
      const allowedMembers = memberLookup(options.members);
      return { hosts: stableHosts, where: (agent: any) => !allowedMembers || allowedMembers.has(`${agent.hostId}:${agent.id}`), groupBy: (agent: any) => agent.workspace.key };
    }, [stableHosts, options.members]);
    const tabWorkspaces = useAgents(tabWorkspacesQuery);
    const tabWorkspaceKeys = useMemoRef(() => new Set(tabWorkspaces.map(group => group.key)), [tabWorkspaces]);
    const projectsQuery = useMemoRef(() => ({
      hosts: stableHosts,
      where: (workspace: any) => (!options.members || tabWorkspaceKeys.has(workspace.ref.key)) && (!allowedWorkspaceKeys || allowedWorkspaceKeys.has(workspace.ref.key)),
      groupBy: (w: any) => ({ key: w.project.key, title: w.projectDisplayName }),
    }), [stableHosts, options.members, tabWorkspaceKeys, allowedWorkspaceKeys]);
    projects = useSteadyList(useWorkspaces(projectsQuery));
  }
  const projectWorkspaceSets = useMemoRef(() => new Map(projects.map(p => [p.key, new Set(p.items.map(w => w.key))])), [projects]);
  if (!projects.length) return <Text style={{ color: view.theme.colors.foregroundMuted, padding: 8, fontSize: 12 }}>{t('No projects')}</Text>;
  return <>{projects.map(p => p.items[0] && !foldersForHost(p.items[0].hostId).some(group => group.projectKey === p.key) && <ProjectBranch key={p.key} reference={p.items[0] as WorkspaceRef} workspaceKeys={projectWorkspaceSets.get(p.key)!} view={view} row={row} excluded={excluded} />)}</>;
}
function ServerChats({ hostId, row, view, excluded = new Set<string>() }: { excluded?: Set<string>; view: PluginSidebarViewProps; hostId: string; row(ref: AgentRef, groupId: string | null, folderHostId?: string, project?: {key:string;title:string}): ReactNode }) {
  const { options, unfiledOrder, agentIndex } = useConversationView();
  const order = unfiledOrder(hostId);
  let agents: readonly AgentRef[];
  if (agentIndex) {
    const matched = useMemoRef(() => queryServerChats(agentIndex, { hostId, excluded, options, order }), [agentIndex, hostId, excluded, options, order]);
    agents = useSteadyList(matched as readonly AgentRef[]);
  } else {
    const agentsQuery = useMemoRef(() => ({ hosts: [hostId], where: (a: any) => !excluded.has(`${a.hostId}:${a.id}`) && matchesConversation(a, options), orderBy: conversationOrder(options, order) }), [hostId, excluded, options, order]);
    agents = useSteadyList(useAgents(agentsQuery));
  }
  return <>{agents.length ? agents.map(agent => row(agent, null)) : <Text style={{ color: view.theme.colors.foregroundMuted, paddingVertical: 6, paddingLeft: 32, fontSize: 12, lineHeight: 16 }}>{t('Empty')}</Text>}</>;
}
function HostBranch({ host, mode, view, row, createFolder, groups = [], excluded = new Set<string>(), folderAction }: { folderAction?: FolderAction; excluded?: Set<string>; createFolder(hostId: string, name: string): Promise<boolean>; groups?: Group[]; host: {serverId: string; label: string; status?: string}; mode: 'server' | 'server-project'; view: PluginSidebarViewProps; row(ref: AgentRef, groupId: string | null, folderHostId?: string, project?: {key:string;title:string}): ReactNode }) {
  const { options, agentIndex } = useConversationView();
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState('');
  const [focused, setFocused] = useState(false);
  const nameInput = useRef<import('react-native').TextInput>(null);
  useEffect(() => { if (adding) nameInput.current?.focus(); else nameInput.current?.blur(); }, [adding]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const c = view.theme.colors;
  const available = !host.status || host.status === 'online';
  const groupMemberKeys = useMemoRef(() => memberKeySet(groups.flatMap(group => group.agentIds), host.serverId), [groups, host.serverId]);
  let hostStatus: { state: string; hasUpdates: boolean };
  if (agentIndex) {
    const stateList = useMemoRef(() => queryHostStates(agentIndex, { hostId: host.serverId, groupMemberKeys, members: options.members }), [agentIndex, host.serverId, groupMemberKeys, options.members]);
    hostStatus = useMemoRef(() => aggregateStates(stateList), [stateList]);
  } else {
    const statesQuery = useMemoRef(() => {
      const allowedMembers = memberLookup(options.members);
      return { where: (agent: any) => (!allowedMembers || allowedMembers.has(`${agent.hostId}:${agent.id}`)) && (agent.hostId === host.serverId || groupMemberKeys.has(`${agent.hostId}:${agent.id}`)) && !quietSubtask(agent), groupBy: (agent: any) => conversationState(agent) };
    }, [options.members, host.serverId, groupMemberKeys]);
    const states = useAgents(statesQuery);
    hostStatus = useMemoRef(() => aggregateStates(states.map(bucket => bucket.key)), [states]);
  }
  async function createGroup() {
    if (!adding || pending.current || !path.trim() || !available) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      if (!await createFolder(host.serverId, path.trim())) { setError('Could not save. Please try again.'); return; }
      setAdding(false); setPath('');
    } catch { setError('Could not save. Check the server connection and try again.'); }
    finally { pending.current = false; setBusy(false); }
  }
  return <Branch stateKey={`host:${host.serverId}`} destination={{ hostId: host.serverId, groupId: null }} title={host.label} icon="server" state={!available ? host.status : hostStatus.state} hasUpdates={hostStatus.hasUpdates} view={view} menuActions={[{ id: 'new-folder', label: t('New folder…'), disabled: !available || busy, onSelect: () => setAdding(true) }]}
    editor={<EntryReveal open={adding} height={view.layout.compact ? 52 : 40}><View style={{ marginLeft: 32, marginRight: 4, marginTop: 2, marginBottom: 6, gap: 4, minWidth: 0 }} {...{ onKeyDown: (event: { key: string; stopPropagation(): void }) => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); setAdding(false); setError(null); } } }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minWidth: 0, borderRadius: 5, borderWidth: 1, borderColor: focused ? c.accent : c.border, backgroundColor: c.surface1 }}>
        <TextInput ref={nameInput} accessibilityLabel={`Folder name on ${host.label}`} accessibilityHint="Choose any folder name. Press Enter to create." value={path} onChangeText={value => { setPath(value); setError(null); }} placeholder={t('Folder name…')} placeholderTextColor={c.foregroundMuted} maxLength={60} editable={adding && !busy} autoFocus={adding} autoCapitalize="none" autoCorrect={false} returnKeyType="go" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onKeyPress={event => { if (event.nativeEvent.key === 'Escape' && !busy) { setAdding(false); setError(null); } }} onSubmitEditing={() => { void createGroup(); }} style={{ flex: 1, minWidth: 0, height: view.layout.compact ? 42 : 30, paddingVertical: 0, paddingHorizontal: 8, color: c.foreground, fontSize: 12, ...(view.layout.platform === 'web' ? { outlineStyle: 'none' as const } : {}) } as import('react-native').TextStyle} />
        <Pressable theme={view.theme} accessibilityRole="button" accessibilityLabel={busy ? 'Creating folder' : 'Create folder'} accessibilityState={{ busy, disabled: busy || !available || !path.trim() }} disabled={!adding || busy || !available || !path.trim()} onPress={() => { void createGroup(); }} style={{ width: view.layout.compact ? 44 : 32, height: view.layout.compact ? 42 : 30, alignItems: 'center', justifyContent: 'center', opacity: path.trim() || busy ? 1 : 0.4 }}>{busy ? <StatusMark loadingColor={options.loadingColor} state="connecting" theme={view.theme} /> : <Glyph name="arrowRight" color={path.trim() && available ? c.accent : c.foregroundMuted} />}</Pressable>
      </View>
    </View></EntryReveal>}>
    {adding && error && <Text accessibilityRole="alert" style={{ color: c.statusDanger, fontSize: 11, lineHeight: 16, marginLeft: 32 }}>{error}</Text>}
    {available ? mode === 'server-project' ? <Projects hosts={[host.serverId]} view={view} row={row} excluded={excluded} /> : <ServerChats hostId={host.serverId} row={row} view={view} excluded={excluded} /> : <Text style={{ color: c.foregroundMuted, padding: 8, fontSize: 11 }}>{host.status === 'connecting' ? t('Connecting…') : host.status === 'error' ? t('Connection error') : t('Offline')}</Text>}
    {groups.filter(group => !group.parentId).map(group => <RootFolder key={group.id} group={group} groups={groups} hostId={host.serverId} view={view} row={row} folderAction={folderAction} />)}
  </Branch>;
}
function FolderConversations({ group, hostId, row }: { group: Group; hostId: string; row(ref: AgentRef, groupId: string | null, folderHostId?: string, project?: {key:string;title:string}): ReactNode }) {
  const { options, agentIndex } = useConversationView();
  let agents: readonly AgentRef[];
  if (agentIndex) {
    const matched = useMemoRef(() => queryFolderAgents(agentIndex, { hostId, agentIds: group.agentIds, options }), [agentIndex, hostId, group.agentIds, options]);
    agents = useSteadyList(matched as readonly AgentRef[]);
  } else {
    const agentsQuery = useMemoRef(() => {
      const memberKeys = memberKeySet(group.agentIds, hostId);
      const hosts = [...new Set(group.agentIds.map(id => memberRef(hostId, id).hostId))];
      return { hosts, where: (agent: any) => memberKeys.has(`${agent.hostId}:${agent.id}`) && matchesConversation(agent, options), orderBy: conversationOrder(options, group.agentIds, hostId) };
    }, [group.agentIds, hostId, options]);
    agents = useSteadyList(useAgents(agentsQuery));
  }
  return <>{agents.map(agent => row(agent, group.id, hostId))}</>;
}
function FolderBranch({ group, groups, hostId, view, row, folderAction }: { folderAction?: FolderAction; group: Group; groups: Group[]; hostId: string; view: PluginSidebarViewProps; row(ref: AgentRef, groupId: string | null, folderHostId?: string, project?: {key:string;title:string}): ReactNode }) {
  const { options, agentIndex } = useConversationView();
  let folderStatus: { state: string; hasUpdates: boolean };
  if (agentIndex) {
    const stateList = useMemoRef(() => {
      const members = [...group.agentIds, ...groups.filter(child => child.parentId === group.id).flatMap(child => child.agentIds)];
      return queryFolderStates(agentIndex, { hostId, memberIds: members, members: options.members });
    }, [agentIndex, group.id, group.agentIds, groups, hostId, options.members]);
    folderStatus = useMemoRef(() => aggregateStates(stateList), [stateList]);
  } else {
    const agentStatesQuery = useMemoRef(() => {
      const members = [...group.agentIds, ...groups.filter(child => child.parentId === group.id).flatMap(child => child.agentIds)];
      const memberKeys = memberKeySet(members, hostId);
      const allowedMembers = memberLookup(options.members);
      const hosts = [...new Set(members.map(id => memberRef(hostId, id).hostId))];
      return { hosts, where: (agent: any) => (!allowedMembers || allowedMembers.has(`${agent.hostId}:${agent.id}`)) && memberKeys.has(`${agent.hostId}:${agent.id}`) && !quietSubtask(agent), groupBy: (agent: any) => conversationState(agent) };
    }, [group.id, group.agentIds, groups, hostId, options.members]);
    const agentStates = useAgents(agentStatesQuery);
    folderStatus = useMemoRef(() => aggregateStates(agentStates.map(bucket => bucket.key)), [agentStates]);
  }
  return <FolderArrival fresh={options.freshFolderId === group.id}><Branch stateKey={`folder:${hostId}:${group.id}`} folderGroup={group} state={folderStatus.state} hasUpdates={folderStatus.hasUpdates} destination={{ hostId, groupId: group.id }} title={group.name} icon="folder" view={view} hoverAction action={<FolderAdd hostId={hostId} group={group} view={view} />} menuActions={folderAction ? [
    { id: 'rename', label: t('Rename…'), onSelect: () => folderAction(hostId, group, 'rename') },
    ...(!group.parentId ? [{ id: 'child', label: t('New subfolder…'), onSelect: () => folderAction(hostId, group, 'child') }] : []),
    { id: 'delete', label: t('Delete folder'), danger: true, onSelect: () => folderAction(hostId, group, 'delete') },
  ] : []}>
    {group.agentIds.length ? <FolderConversations group={group} hostId={hostId} row={row} /> : <View style={{ minHeight: view.layout.compact ? 36 : 28, justifyContent: 'center' }}><Text style={{ color: view.theme.colors.foregroundMuted, paddingVertical: 6, paddingLeft: 32, fontSize: 12, lineHeight: 16 }}>{t('Empty')}</Text></View>}
    {groups.filter(child => child.parentId === group.id).map(child => <RootFolder key={child.id} group={child} groups={[]} hostId={hostId} view={view} row={row} folderAction={folderAction} />)}
  </Branch></FolderArrival>;
}
// A placed project keeps the native project row, appearance, status and workspace members.
function PlacedProject({ group, groups, hostId, view, row, folderAction }: Parameters<typeof FolderBranch>[0]) {
  const { options, foldersForHost, agentIndex, projectsByKey } = useConversationView();
  let workspaces: readonly WorkspaceRef[];
  let visibleWorkspaces: readonly WorkspaceRef[];
  let hasExplicitMembers: boolean;
  if (agentIndex && projectsByKey) {
    workspaces = useMemoRef(
      () => ((group.projectKey ? projectsByKey.get(group.projectKey)?.items.filter(w => w.hostId === hostId) : undefined) ?? []) as readonly WorkspaceRef[],
      [projectsByKey, group.projectKey, hostId],
    );
    const tabSet = useMemoRef(() => queryTabWorkspaceKeys(agentIndex, [hostId], options.members), [agentIndex, hostId, options.members]);
    visibleWorkspaces = useMemoRef(() => {
      const allowedWs = options.workspaceKeys ? new Set(options.workspaceKeys) : null;
      return workspaces.filter(workspace => (!tabSet || tabSet.has(workspace.key)) && (!allowedWs || allowedWs.has(workspace.key)));
    }, [workspaces, tabSet, options.workspaceKeys]);
    hasExplicitMembers = useMemoRef(
      () => queryExplicitProjectMembers(agentIndex, { hostId, agentIds: group.agentIds, options }),
      [agentIndex, hostId, group.agentIds, options],
    );
  } else {
    const workspacesQuery = useMemoRef(() => ({ hosts: [hostId], where: (workspace: any) => workspace.project.key === group.projectKey }), [hostId, group.projectKey]);
    workspaces = useWorkspaces(workspacesQuery);
    const tabWorkspacesQuery = useMemoRef(() => {
      if (!options.members) return { hosts: [hostId], where: () => false, groupBy: (agent: any) => agent.workspace.key };
      const allowedMembers = memberLookup(options.members);
      return { hosts: [hostId], where: (agent: any) => allowedMembers!.has(`${agent.hostId}:${agent.id}`), groupBy: (agent: any) => agent.workspace.key };
    }, [hostId, options.members]);
    const tabWorkspaces = useAgents(tabWorkspacesQuery);
    visibleWorkspaces = useMemoRef(() => {
      const tabSet = options.members ? new Set(tabWorkspaces.map(bucket => bucket.key)) : null;
      const allowedWs = options.workspaceKeys ? new Set(options.workspaceKeys) : null;
      return workspaces.filter(workspace => (!tabSet || tabSet.has(workspace.key)) && (!allowedWs || allowedWs.has(workspace.key)));
    }, [workspaces, options.members, tabWorkspaces, options.workspaceKeys]);
    const explicitMembersQuery = useMemoRef(() => {
      if (!group.agentIds.length) return { hosts: [hostId], where: () => false };
      const memberKeys = memberKeySet(group.agentIds, hostId);
      const hosts = [...new Set(group.agentIds.map(id => memberRef(hostId, id).hostId))];
      const baseOptions = { ...options, search: '', filter: 'all' as const };
      return { hosts, where: (agent: any) => memberKeys.has(`${agent.hostId}:${agent.id}`) && matchesConversation(agent, baseOptions) };
    }, [group.agentIds, hostId, options]);
    hasExplicitMembers = useAgents(explicitMembersQuery).length > 0;
  }
  const hostFolders = foldersForHost(hostId);
  const excluded = useMemoRef(() => new Set(hostFolders.filter(folder => folder.id !== group.id).flatMap(folder => folder.agentIds.map(id => { const ref = memberRef(hostId, id); return `${ref.hostId}:${ref.agentId}`; }))), [hostFolders, group.id, hostId]);
  const visibleWorkspaceKeys = useMemoRef(() => new Set(visibleWorkspaces.map(workspace => workspace.key)), [visibleWorkspaces]);
  if (workspaces.length && !visibleWorkspaces.length && !hasExplicitMembers) return null;
  const reference = visibleWorkspaces[0] ?? (hasExplicitMembers ? workspaces[0] : undefined);
  return reference ? <ProjectBranch reference={reference} workspaceKeys={visibleWorkspaceKeys} view={view} row={row} excluded={excluded}>{groups.filter(child => child.parentId === group.id).map(child => <RootFolder key={child.id} group={child} groups={[]} hostId={hostId} view={view} row={row} folderAction={folderAction} />)}</ProjectBranch> : <FolderBranch group={group} hostId={hostId} groups={[]} view={view} row={row} />;
}
function RootFolder(props: Parameters<typeof FolderBranch>[0]) {
  return props.group.projectKey ? <PlacedProject {...props} /> : <FolderBranch {...props} />;
}
export function ProjectFolder({ options, agentIndex, projects, projectsByKey, foldersForHost, chooseDestination, pickerTree, getPickerTree, addConversations, revision, ...props }: Parameters<typeof FolderBranch>[0] & { agentIndex?: AgentIndex; projects?: readonly ProjectGroupEntry[]; projectsByKey?: ReadonlyMap<string, ProjectGroupEntry>; pickerTree?: import('react').ContextType<typeof ConversationViewContext>['pickerTree']; getPickerTree?: import('react').ContextType<typeof ConversationViewContext>['getPickerTree']; addConversations?: import('react').ContextType<typeof ConversationViewContext>['addConversations']; revision?: string; options: ConversationOptions; chooseDestination?(destination: ConversationDestination): void; foldersForHost(hostId: string): Group[] }) {
  const ctx = useMemoRef(() => ({ options, agentIndex, projects, projectsByKey, foldersForHost, chooseDestination, pickerTree, getPickerTree, addConversations, revision, unfiledOrder: () => [] as readonly string[] }), [options, agentIndex, projects, projectsByKey, foldersForHost, chooseDestination, pickerTree, getPickerTree, addConversations, revision]);
  return <ConversationViewContext.Provider value={ctx}><View style={{ marginLeft: props.group.parentId ? 12 : 0 }}><PlacedProject {...props} /></View></ConversationViewContext.Provider>;
}
export function AutomaticTree({ pickerTree, getPickerTree, mode, hosts, view, row, createFolder, foldersForHost, folderAction, assignedConversations, conversationOptions = defaultConversationOptions, agentIndex, projects, projectsByKey, addConversations, revision, unfiledOrder = () => [] }: { agentIndex?: AgentIndex; projects?: readonly ProjectGroupEntry[]; projectsByKey?: ReadonlyMap<string, ProjectGroupEntry>; pickerTree?: import('react').ContextType<typeof ConversationViewContext>['pickerTree']; getPickerTree?: import('react').ContextType<typeof ConversationViewContext>['getPickerTree']; addConversations?: import('react').ContextType<typeof ConversationViewContext>['addConversations']; revision?: string; assignedConversations?: Set<string>; conversationOptions?: ConversationOptions; unfiledOrder?(hostId: string): readonly string[]; folderAction?: FolderAction; createFolder(hostId: string, name: string): Promise<boolean>; foldersForHost(hostId: string): Group[]; mode: 'server' | 'project' | 'server-project'; hosts: readonly { serverId: string; label: string; status?: string }[]; view: PluginSidebarViewProps; row(ref: AgentRef, groupId: string | null, folderHostId?: string, project?: {key:string;title:string}): ReactNode }) {
  const ctx = useMemoRef(() => ({ pickerTree, getPickerTree, options: conversationOptions, agentIndex, projects, projectsByKey, unfiledOrder, foldersForHost, addConversations, revision }), [pickerTree, getPickerTree, conversationOptions, agentIndex, projects, projectsByKey, unfiledOrder, foldersForHost, addConversations, revision]);
  const hostIds = useMemoRef(() => hosts.map(h => h.serverId), [hosts]);
  if (!hosts.length) return <Text style={{ color: view.theme.colors.foregroundMuted, padding: 8 }}>{t('No connected servers')}</Text>;
  const excluded = assignedConversations ?? new Set(hosts.flatMap(host => foldersForHost(host.serverId).flatMap(group => group.agentIds.map(id => { const ref = memberRef(host.serverId, id); return `${ref.hostId}:${ref.agentId}`; }))));
  const rootFolders = hosts.flatMap(host => foldersForHost(host.serverId).filter(group => (group.topLevel || mode === 'project') && !group.parentId).map(group => <RootFolder key={`${host.serverId}:${group.id}`} group={group} groups={foldersForHost(host.serverId)} hostId={host.serverId} view={view} row={row} folderAction={folderAction} />));
  return <ConversationViewContext.Provider value={ctx}>{mode === 'project' ? <Projects hosts={hostIds} view={view} row={row} excluded={excluded} /> : hosts.map(host => {
    const groups = foldersForHost(host.serverId);
    const rootIds = new Set(groups.filter(group => group.topLevel).map(group => group.id));
    return <HostBranch key={host.serverId} host={host} mode={mode} view={view} row={row} createFolder={createFolder} folderAction={folderAction} excluded={excluded} groups={groups.filter(group => !group.topLevel && !(group.parentId && rootIds.has(group.parentId)))} />;
  })}{rootFolders}</ConversationViewContext.Provider>;
}
