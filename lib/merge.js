/**
 * Pure merge helpers for subagent agentOptions overrides.
 */
/**
 * Apply a user selection over existing request agentOptions.
 * Only non-route request fields survive; the user owns the complete route.
 * The effort key is always present: an explicit undefined keeps the host from
 * giving a child on the parent's route the parent's effort.
 */
export function mergeAgentOptions(requested, selection) {
    const { provider: _provider, model: _model, reasoningEffort: _effort, ...other } = requested ?? {};
    return {
        ...other,
        provider: selection.provider,
        model: selection.model,
        reasoningEffort: selection.reasoningEffort,
    };
}
