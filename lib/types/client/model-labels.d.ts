/** How picker rows name a model so that no two rows in one list read the same. */
export interface LabelChoice {
    readonly provider: string;
    readonly providerName: string;
    readonly model: string;
    readonly name: string;
    readonly description?: string;
}
export interface RowLabel {
    /** Second line under the name; present only when the name alone is ambiguous where the row is shown. */
    readonly detail?: string;
    /** Accessible name of every control in the row: the name, its provider, and the route when the name repeats inside one provider. */
    readonly spoken: string;
    /** Tooltip: name and provider, the route ids, then the description. */
    readonly title: string;
}
/**
 * Labels for one catalog. A name that repeats inside one provider shows its
 * route wherever the row appears; the whole catalog decides this, so a row
 * keeps its shape while a search narrows the list. Call the result with the
 * rows of one list and whether that list mixes providers (favorites, recents):
 * there a name the list holds from more than one provider also shows its
 * provider. Rows under a provider heading never need it.
 */
export declare function rowLabels<T extends LabelChoice>(choices: readonly T[]): (rows: readonly T[], mixed: boolean) => (row: T) => RowLabel;
