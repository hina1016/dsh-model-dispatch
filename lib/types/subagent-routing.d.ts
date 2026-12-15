/** Wrap the host's start entry and native child model choice; the authority owns every model field. */
import type { Context } from '@deepseek-ai/cordis';
import type { RouteEnforcer } from './route-enforcer.ts';
/**
 * Installs whenever the host provides `subagents`, so the plugin itself never
 * waits on it. A missing start entry is reported by the model-lock seam check,
 * which pauses delegation until the host provides it; so is a start request
 * whose parent agent cannot be read.
 */
export declare function installSubagentRouting(ctx: Context, authority: RouteEnforcer): void;
