/** Render native model options and their detail panes without taking ownership of their declared slots. */
import { type ReactNode } from 'react';
import type { StoredEntry, Translate } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { MenuControls, MenuOptionControls } from './ModelPicker.tsx';
declare const OPTIONS = "conversation.input.model.options";
declare const PANES = "conversation.input.model.pane";
type NativeSlot = typeof OPTIONS | typeof PANES;
/** The slot registry reads this bridge uses; each is checked before use. */
export interface NativeSlotsFace {
    entriesOfSlot?(key: NativeSlot): readonly StoredEntry[] | undefined;
    getVersion?(key: NativeSlot): number;
    subscribe?(key: NativeSlot, listener: () => void): () => void;
}
export interface NativeModelOptionsHost {
    options: () => readonly StoredEntry[];
    panes: () => readonly StoredEntry[];
    subscribe: (listener: () => void) => () => void;
    translate: (namespace: string) => Translate;
}
export type NativeModelOptionsOwner = MenuOptionControls;
/** The registry reads `slots` lacks. Without any one of them this bridge shows no native entry. */
export declare function missingSlotReads(slots: NativeSlotsFace): string[];
/**
 * The stock picker remains the declarer of the options and pane slots. A
 * shadowing entry cannot declare them again (one declarer per slot). Read the
 * entries each slot renders instead of replacing native components or their
 * services.
 */
export declare function nativeModelOptionsHost(slots: NativeSlotsFace, translate: NativeModelOptionsHost['translate']): NativeModelOptionsHost | undefined;
export declare function NativeModelOptions({ host, sessionId, standard, reportPresence, dismissForConfirmation, ...controls }: {
    host: NativeModelOptionsHost;
    sessionId: string;
    standard: Record<string, unknown>;
} & NativeModelOptionsOwner): ReactNode;
/** The pane registered under `paneKey`, given the same controls a native menu passes. */
export declare function NativeModelPane({ host, sessionId, standard, paneKey, ...controls }: {
    host: NativeModelOptionsHost;
    sessionId: string;
    standard: Record<string, unknown>;
    paneKey: string;
} & MenuControls): ReactNode;
export {};
