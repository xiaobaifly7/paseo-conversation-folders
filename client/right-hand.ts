import { useEffect, useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';
import type { PluginClientContext, PluginSidebarViewProps } from '@getpaseo/plugin/client';

/** The folder list as a tab of Paseo's Explorer, the sidebar on the right. */
export const PANEL_ID = 'folders';
export type Side = 'left' | 'right';
export type Placement = 'sidebar' | 'explorer';

let client: Pick<PluginClientContext, 'openPanel'> | null = null;
export function setPanelClient(next: Pick<PluginClientContext, 'openPanel'> | null) { client = next; }

// In-memory follow state; pauses when the user navigates from the docked left list (reachable only while Explorer is closed on a 640pt tablet).
let following = true;
export function resumeFollowing() { following = true; }

/** A tablet in the app, not a phone turned sideways (Paseo goes compact below 600 points, so a sideways phone can be wide). */
export function isTablet(layout: PluginSidebarViewProps['layout'], width: number, height: number) {
  return layout.platform !== 'web' && !layout.compact && Math.min(width, height) >= 600;
}

/** Upright, a small tablet fits one sidebar, and the right one sits under the hand that holds it. */
export function defaultSide(layout: PluginSidebarViewProps['layout'], width: number, height: number): Side {
  return isTablet(layout, width, height) && width < 768 ? 'right' : 'left';
}

/**
 * Shows the list in a workspace's Explorer. Paseo keeps Explorer tabs per workspace, so each workspace opened needs it.
 * Another host's workspace belongs to that host's installation of this plugin.
 */
export function showOnRight(workspace: { hostId: string; id: string } | null | undefined, ownHost: string | null) {
  if (!client || !workspace || workspace.hostId !== ownHost) return;
  // Paseo throws when the workspace or Explorer is not available yet; the list stays on the left until the next workspace.
  try { client.openPanel(PANEL_ID, { workspaceId: workspace.id, location: 'explorer' }); } catch (error) { console.warn('conversation-folders: Explorer tab not opened', error); }
}

// The docked sidebar is told which conversation is open; the Explorer panel is not, so the sidebar shares it.
type Active = PluginSidebarViewProps['active'];
let active: Active = { workspace: null, agent: null };
const listeners = new Set<() => void>();
export function publishActive(next: Active) {
  if (next.workspace?.key === active.workspace?.key && next.agent?.key === active.agent?.key) return;
  active = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useSharedActive(): Active { return useSyncExternalStore(subscribe, () => active, () => active); }

/**
 * Which side this device lists conversations on; `saved` is undefined until the device setting has loaded. On the right,
 * the docked sidebar keeps the list open in the Explorer of every workspace the user reaches, by any route, and hands
 * the open conversation to the panel. Only a tablet acts on it: a compact layout shows Explorer as a sheet over the chat.
 */
export function useListSide(view: PluginSidebarViewProps & { placement?: Placement }, saved: Side | null | undefined, save: (side: Side) => void, ownHost: string | null) {
  const { width, height } = useWindowDimensions();
  const side = saved ?? defaultSide(view.layout, width, height);
  // Phones use Paseo's drawer, and desktops can add the tab from Explorer's + menu.
  const choosable = isTablet(view.layout, width, height);
  const docked = view.placement !== 'explorer';
  const keepRight = docked && choosable && saved !== undefined && side === 'right';
  useEffect(() => { if (docked) publishActive(view.active); });
  const workspaceKey = view.active.workspace?.key;
  useEffect(() => { if (keepRight && following) showOnRight(view.active.workspace, ownHost); }, [keepRight, workspaceKey, ownHost]);
  return {
    side,
    choosable,
    setSide(next: Side) {
      if (next === 'right') following = true;
      save(next);
      if (choosable && next === 'right') showOnRight(view.active.workspace, ownHost);
    },
    wrap(navigation: PluginSidebarViewProps['navigation']): PluginSidebarViewProps['navigation'] {
      if (!docked || !choosable || side !== 'right') return navigation;
      return {
        ...navigation,
        openAgent(ref) { following = false; navigation.openAgent(ref); },
        openWorkspace(ref) { following = false; navigation.openWorkspace(ref); },
      };
    },
  };
}
