import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { LocaleKey } from './locales.ts';
interface TeamworkSwitchProps {
    enabled: boolean;
    locked: boolean;
    confirmDisable: boolean;
    requestDisableConfirmation: () => void;
    selectTeamMode: (enabled: boolean) => Promise<string | null>;
    team: Translate;
    t: (key: LocaleKey) => string;
}
export declare function TeamworkSwitch({ enabled, locked, confirmDisable, requestDisableConfirmation, selectTeamMode, team, t }: TeamworkSwitchProps): import("react").JSX.Element;
export {};
