import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ModelSelectionConfig } from '../shared.ts';
import { type ModelCatalogAccess } from './ModelPicker.tsx';
import type { RouteStatusStore } from './route-status-store.ts';
import type { LocaleKey } from './locales.ts';
export interface SubagentModelBadgeInjected {
    routes: RouteStatusStore;
    access: ModelCatalogAccess;
    t: (key: LocaleKey) => string;
}
export type SubagentModelBadgeProps = PropsRuntime<'conversation.session.header.actions'> & Partial<SubagentModelBadgeInjected>;
/** Provider, model and effort ids of a route, or a dash without one. */
export declare const describeRoute: (value?: ModelSelectionConfig) => string;
export interface BadgePanelPosition {
    left: number;
    top: number;
    width: number;
    maxHeight: number;
}
/**
 * The open panel sits below the badge, right-aligned to it and kept 12px
 * inside the viewport. The header clips whatever overflows it, so the panel
 * floats in a document-level layer at fixed coordinates.
 */
export declare function badgePanelPosition(trigger: {
    right: number;
    bottom: number;
}, viewport: {
    width: number;
    height: number;
}): BadgePanelPosition;
export declare function SubagentModelBadge(props: SubagentModelBadgeProps): import("react").JSX.Element | null;
