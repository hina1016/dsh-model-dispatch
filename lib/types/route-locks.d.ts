import { type RouteLock } from './route-contract.ts';
import type { ModelSelectionConfig } from './shared.ts';
export declare function validSelection(value: unknown): value is ModelSelectionConfig;
export interface LockStore {
    ready(): Promise<void>;
    get(id: string): RouteLock | undefined;
    set(lock: RouteLock): Promise<void>;
    /** Replace or remove a child's lock only while it still has the expected revision (none: no lock). */
    replace(childId: string, lock: RouteLock | undefined, expected: string | undefined): Promise<void>;
}
export declare class RouteLockStore implements LockStore {
    private path;
    private values;
    private loading?;
    private writing;
    constructor(path?: string);
    ready(): Promise<void>;
    get(id: string): RouteLock | undefined;
    set(lock: RouteLock): Promise<void>;
    replace(childId: string, lock: RouteLock | undefined, expected: string | undefined): Promise<void>;
    /** One write at a time; memory changes only after the file does. */
    private write;
    private load;
}
