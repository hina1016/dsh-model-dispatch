/** One searchable, keyboard-accessible model menu shared by every surface. */
import { type FC, type ReactNode } from 'react';
import type { ModelSelection, SessionId } from '@deepseek-ai/dsh-api-remotes/client';
import { type ModelSelectionConfig } from '../shared.ts';
import type { LocaleKey } from './locales.ts';
/** The catalog fields this picker reads; the host owns the full shape and where it is declared. */
export interface ModelCatalog {
    groups: readonly {
        id: string;
        name: string;
        models: readonly {
            id: string;
            name: string;
            description?: string;
            reasoning?: {
                defaultEffort?: string;
                efforts: readonly {
                    id: string;
                    name: string;
                    description?: string;
                }[];
            };
        }[];
    }[];
    failures: readonly {
        name: string;
    }[];
}
export interface ModelCatalogAccess {
    loadCatalog: () => Promise<ModelCatalog>;
    currentSelection: (sessionId: SessionId) => ModelSelection | undefined;
}
/** Selection state and feedback a native menu option or detail pane receives. */
export interface MenuControls {
    locked: boolean;
    dismiss: () => void;
    reportFailure: (message: string) => void;
}
/** A native option's request to show its detail pane inside this menu. */
export interface MenuPaneRef {
    key: string;
    title: string;
}
export interface MenuOptionControls extends MenuControls {
    openPane: (pane: MenuPaneRef) => void;
    /** Whether any option is registered; each may still render nothing, and the stylesheet hides an empty group. */
    reportPresence: (present: boolean, layout?: 'menu' | 'inline') => void;
    dismissForConfirmation?: () => void;
}
/** A portal that keeps this package's style scope where the host isolates package styles. */
export type MenuPortal = FC<{
    children?: ReactNode;
}>;
/**
 * Optional seam `useDocumentPortal`, a standard prop of slot components: the
 * pickers under a slot component mount their menus through it. Without it the
 * menus mount straight into the document body.
 */
export declare function MenuPortalScope({ standard, children }: {
    standard: object;
    children: ReactNode;
}): import("react").JSX.Element;
/** Mounts a floating layer through the enclosing scope's document portal, or straight into the body. */
export declare function useMenuMount(): (layer: ReactNode) => ReactNode;
export interface ModelPickerProps {
    sessionId: SessionId | undefined;
    access: ModelCatalogAccess;
    value: ModelSelectionConfig | undefined;
    onChange: (next: ModelSelectionConfig) => void | Promise<void>;
    t: (key: LocaleKey) => string;
    disabled?: boolean;
    className?: string;
    compact?: boolean;
    placement?: 'top' | 'bottom';
    fallbackLabel?: string;
    requireSession?: boolean;
    /** Retained for callers: opening a picker never persists an implicit seed. */
    seed?: boolean;
    /** Accessible control/menu label without another visible trigger prefix. */
    controlLabel?: string;
    /** A note the trigger's tooltip adds below its label, such as why it is read-only. */
    triggerHint?: string;
    /** Full-width setting control; chat chips keep their compact layout. */
    stretch?: boolean;
    roleLabel?: string;
    scopeHint?: string;
    sourceLabel?: string;
    onClear?: () => void | Promise<void>;
    clearLabel?: string;
    /** Main-chat native options. They are not model choices and do not alter the draft. */
    renderOptions?: (controls: MenuOptionControls) => ReactNode;
    /** A native option's detail pane, shown in place of the model list until Back or Escape. */
    renderPane?: (key: string, controls: MenuControls) => ReactNode;
}
export declare function ModelPicker({ sessionId, access, value, onChange, t, disabled, className, placement, fallbackLabel, requireSession, roleLabel, controlLabel, triggerHint, stretch, scopeHint, sourceLabel, onClear, clearLabel, compact, renderOptions, renderPane }: ModelPickerProps): import("react").JSX.Element;
