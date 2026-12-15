import { patchMethod } from "./method-patch.js";
function readableParent(spec) {
    const parent = spec?.parent;
    return typeof parent === 'object' && parent !== null && typeof parent.id === 'string';
}
/**
 * Installs whenever the host provides `subagents`, so the plugin itself never
 * waits on it. A missing start entry is reported by the model-lock seam check,
 * which pauses delegation until the host provides it; so is a start request
 * whose parent agent cannot be read.
 */
export function installSubagentRouting(ctx, authority) {
    ctx.inject(['subagents'], scope => {
        const runtime = scope.subagents;
        scope.effect(() => {
            const original = runtime.startActivation;
            if (typeof original !== 'function')
                return () => { };
            const wrapped = async (spec) => {
                const readable = readableParent(spec);
                authority.admitStart(readable);
                return authority.delegate(spec.provider, spec.parent, spec.agentOptions, agentOptions => original.call(runtime, { ...spec, agentOptions }));
            };
            return patchMethod(runtime, 'startActivation', wrapped);
        }, 'model-switch: enforce user routing at every native start');
        // Optional seam `subagents.selectModel`: without it the host has no native
        // way to change a child's model, so there is nothing to keep in step.
        scope.effect(() => {
            const original = runtime.selectModel;
            if (typeof original !== 'function')
                return () => { };
            const wrapped = (childId, selection, owner, ...rest) => authority.select(childId, selection, owner, chosen => original.call(runtime, childId, chosen, owner, ...rest));
            return patchMethod(runtime, 'selectModel', wrapped);
        }, 'model-switch: keep native child model choices in the lock');
    });
}
