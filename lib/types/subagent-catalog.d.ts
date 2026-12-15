/** Human menus use the live catalog. Model tools report only the user route.
 * Preserve native tool schemas/lifecycle and discard conflicting machine choices
 * before native allowlist validation; every start still passes the authority.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { ToolDefinition } from '@deepseek-ai/dsh-tools';
import type { ModelSelectionConfig } from './shared.ts';
import type { RouteEnforcer } from './route-enforcer.ts';
/** No stale cache: model additions/removals apply to the next delegation. */
export declare function assertCatalogRoute(ctx: Context, selection: ModelSelectionConfig): Promise<void>;
/**
 * Adapt native delegation tool bodies before a step offers them and before a
 * call runs them; restore them on unload. One definition serves every
 * session, so the adapted body reads the calling session's route per call.
 */
export declare function installSubagentCatalog(ctx: Context, authority: RouteEnforcer): void;
/** Native delegation's canonical output, an activation and its name, identifies aliases without matching prose. */
export declare function isDelegationTool(definition: ToolDefinition): boolean;
