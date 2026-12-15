/**
 * Pure merge helpers for subagent agentOptions overrides.
 */
import type { AgentOptions } from '@deepseek-ai/dsh-agent';
import type { ModelSelectionConfig } from './shared.ts';
/**
 * Apply a user selection over existing request agentOptions.
 * Only non-route request fields survive; the user owns the complete route.
 * The effort key is always present: an explicit undefined keeps the host from
 * giving a child on the parent's route the parent's effort.
 */
export declare function mergeAgentOptions(requested: AgentOptions | undefined, selection: ModelSelectionConfig): AgentOptions;
