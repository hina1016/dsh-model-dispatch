/** Wrap the host's start entry and native child model choice; the authority owns every model field. */
import type { Context } from '@deepseek-ai/cordis'
import type { AgentOptions } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-subagent'
import { patchMethod } from './method-patch.ts'
import type { RouteEnforcer, RoutingAgent } from './route-enforcer.ts'
import type { ModelSelectionConfig } from './shared.ts'
/** The activation fields the lock reads and rewrites; every other field passes through untouched. */
interface ActivationSpec { provider: string; parent?: unknown; agentOptions?: AgentOptions; [key: string]: unknown }
interface Runtime {
  startActivation?: (spec: ActivationSpec) => Promise<unknown>
  selectModel?: (childId: string, selection: ModelSelectionConfig, authority: unknown, ...rest: unknown[]) => Promise<unknown>
}
function readableParent(spec: ActivationSpec | undefined): spec is ActivationSpec & { parent: RoutingAgent } {
  const parent = spec?.parent as { id?: unknown } | null | undefined
  return typeof parent === 'object' && parent !== null && typeof parent.id === 'string'
}
/**
 * Installs whenever the host provides `subagents`, so the plugin itself never
 * waits on it. A missing start entry is reported by the model-lock seam check,
 * which pauses delegation until the host provides it; so is a start request
 * whose parent agent cannot be read.
 */
export function installSubagentRouting(ctx: Context, authority: RouteEnforcer): void {
  ctx.inject(['subagents'], scope => {
    const runtime = scope.subagents as unknown as Runtime
    scope.effect(() => {
      const original = runtime.startActivation
      if (typeof original !== 'function') return () => {}
      const wrapped: typeof original = async spec => {
        const readable = readableParent(spec)
        authority.admitStart(readable)
        return authority.delegate(spec.provider, spec.parent, spec.agentOptions,
          agentOptions => original.call(runtime, { ...spec, agentOptions }))
      }
      return patchMethod(runtime, 'startActivation', wrapped)
    }, 'model-switch: enforce user routing at every native start')
    // Optional seam `subagents.selectModel`: without it the host has no native
    // way to change a child's model, so there is nothing to keep in step.
    scope.effect(() => {
      const original = runtime.selectModel
      if (typeof original !== 'function') return () => {}
      const wrapped: typeof original = (childId, selection, owner, ...rest) => authority.select(childId, selection, owner,
        chosen => original.call(runtime, childId, chosen, owner, ...rest))
      return patchMethod(runtime, 'selectModel', wrapped)
    }, 'model-switch: keep native child model choices in the lock')
  })
}
