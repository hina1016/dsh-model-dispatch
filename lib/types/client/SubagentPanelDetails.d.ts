import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { RouteStatusStore, RouteSnapshot } from './route-status-store.ts';
import type { LocaleKey } from './locales.ts';
export interface SubagentPanelDetailsInjected {
    routes: RouteStatusStore;
    t: (key: LocaleKey) => string;
}
export type SubagentPanelDetailsProps = PropsRuntime<'conversation.session.panel.activity.item.details'> & Partial<SubagentPanelDetailsInjected>;
export declare function SubagentPanelDetails({ itemId, routes, t }: SubagentPanelDetailsProps): import("react").JSX.Element | null;
/** The lock state in words; the host status decides, never a local guess. */
export declare function lockState(snap: RouteSnapshot, t: (key: LocaleKey) => string): string;
