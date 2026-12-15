/** The session's own model chip: native admission and live projection state, for a root session or a child. */
import { type ReactNode } from 'react';
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ModelSelectionConfig } from '../shared.ts';
import { type MenuControls, type MenuOptionControls, type ModelCatalogAccess } from './ModelPicker.tsx';
import type { MainModelStore } from './config-store.ts';
import type { LocaleKey } from './locales.ts';
export interface SessionModelPickerInjected {
    access: ModelCatalogAccess;
    mainStore: MainModelStore;
    t: (key: LocaleKey) => string;
    /** A subagent session: its chip shows the child's own model and never the new-session default. */
    child: boolean;
    /** Saves through the host entry this session's choices go to; absent when the host takes none. */
    select?: (selection: ModelSelectionConfig) => Promise<void>;
    /** The host seam a save would need and lacks; the read-only chip names it. */
    missingSeam?: string;
    renderNativeOptions?: (standard: Record<string, unknown>, controls: MenuOptionControls) => ReactNode;
    renderNativePane?: (standard: Record<string, unknown>, paneKey: string, controls: MenuControls) => ReactNode;
}
export type SessionModelPickerProps = PropsRuntime<'conversation.input.model'> & Partial<SessionModelPickerInjected>;
export declare function SessionModelPicker({ access, mainStore, t, child, select, missingSeam, renderNativeOptions, renderNativePane, ...standard }: SessionModelPickerProps): import("react").JSX.Element | null;
