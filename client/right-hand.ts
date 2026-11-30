import { useEffect, useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';
import type { PluginClientContext, PluginSidebarViewProps } from '@getpaseo/plugin/client';

/** The folder list as a tab of Paseo's Explorer, the sidebar on the right. */
export const PANEL_ID = 'folders';
export type Side = 'left' | 'right';
export type Placement = 'sidebar' | 'explorer';

let client: Pick<PluginClientContext, 'openPanel'> | null = null;
export function setPanelClient(next: Pick<PluginClientContext, 'openPanel'> | null) { client = next; }

/** A portrait small tablet fits one sidebar, and the right one sits under the hand that holds it. */
export function defaultSide(layout: PluginSidebarViewProps['layout'], width: number): Side {
  return layout.platform !== 'web' && !layout.compact && width < 768 ? 'right' : 'left';
}

/**
 * Shows the list in a workspace's Explorer. Paseo keeps Explorer tabs per workspace, so each workspace opened needs it.
 * Another host's workspace belongs to that host's installation of this plugin.
 */
export function showOnRight(workspace: { hostId: string; id: string } | null | undefined, ownHost: string | null) {
  if (client && workspace && workspace.hostId === ownHost) client.openPanel(PANEL_ID, { workspaceId: workspace.id, location: 'explorer' });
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
 * Which side this device lists conversations on. On the right, the docked sidebar keeps the list open in the Explorer of
 * every workspace the user reaches, by any route, and hands the open conversation to the panel.
 */
export function useListSide(view: PluginSidebarViewProps & { placement?: Placement }, saved: Side | null | undefined, save: (side: Side) => void, ownHost: string | null) {
  const { width } = useWindowDimensions();
  const side = saved ?? defaultSide(view.layout, width);
  const docked = view.placement !== 'explorer';
  useEffect(() => { if (docked) publishActive(view.active); });
  const workspaceKey = view.active.workspace?.key;
  useEffect(() => { if (docked && side === 'right') showOnRight(view.active.workspace, ownHost); }, [docked, side, workspaceKey, ownHost]);
  return {
    side,
    // A tablet in the app chooses; phones use Paseo's drawer, and desktops can add the tab from Explorer's + menu.
    choosable: view.layout.platform !== 'web' && !view.layout.compact,
    setSide(next: Side) { save(next); if (next === 'right') showOnRight(view.active.workspace, ownHost); },
  };
}
