/** Human menus use the live catalog. Model tools report only the user route.
 * Preserve native tool schemas/lifecycle and discard conflicting machine choices
 * before native allowlist validation; every start still passes the authority.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ModelSelectionConfig } from './shared.ts'
import { delegationSelection } from './delegation-selection.ts'
import type { RouteEnforcer, RoutingAgent } from './route-enforcer.ts'

interface CatalogRuntime {
  listProviders(): { id: string }[]
  listModels(provider: string): Promise<{ id: string }[]>
}
function catalog(ctx: Context): CatalogRuntime {
  const llm = ctx.get('llm') as CatalogRuntime | undefined
  if (!llm) throw new Error('The host model catalog is unavailable')
  return llm
}

/** No stale cache: model additions/removals apply to the next delegation. */
export async function assertCatalogRoute(ctx: Context, selection: ModelSelectionConfig): Promise<void> {
  const llm = catalog(ctx)
  if (!llm.listProviders().some(provider => provider.id === selection.provider)
    || !(await llm.listModels(selection.provider)).some(model => model.id === selection.model)) {
    throw new Error(`Model route ${selection.provider}/${selection.model} is not in the current model catalog`)
  }
}

/**
 * Adapt native delegation tool bodies before a step offers them and before a
 * call runs them; restore them on unload. One definition serves every
 * session, so the adapted body reads the calling session's route per call.
 */
export function installSubagentCatalog(ctx: Context, authority: RouteEnforcer): void {
  ctx.inject(['tools'], scope => {
    const restorations = new WeakMap<ToolDefinition, { original: ToolDefinition['execute']; wrapped: ToolDefinition['execute'] }>()
    const definitions = new Set<WeakRef<ToolDefinition>>()
    const adapt = (definition: ToolDefinition | undefined): void => {
      if (!definition || restorations.has(definition)) return
      const original = definition.execute
      const wrapped: ToolDefinition['execute'] = definition.name === 'list_subagent_models'
        ? async (_args, exec) => {
          if (!exec.agent) throw new Error('A parent agent is required')
          const decision = await authority.resolve(exec.agent as unknown as RoutingAgent)
          const route = decision.selection
          return `User-locked child model: ${route.provider}/${route.model}${route.reasoningEffort === undefined ? '' : ' · ' + route.reasoningEffort}. Model and effort arguments cannot change this route. Omit them when delegating.`
        }
        : async (args, exec) => {
          const request = args as Record<string, unknown>
          const { provider, model, reasoning_effort, ...nativeArgs } = request
          // Like the native tool, an empty string is an omitted field.
          const routed = hasText(provider) || hasText(model) || hasText(reasoning_effort)
          if (!exec.agent) {
            if (!routed) return original.call(definition, args, exec)
            throw new Error('A child model selection requires a parent agent')
          }
          exec.signal.throwIfAborted()
          // Only the fields the model wrote are its request: a route the host
          // fills in for omitted ones (its default, or this tool's configured
          // options) is not, so a call without any records no conflict.
          return delegationSelection.run({
            parent: exec.agent,
            ...hasText(provider) ? { provider } : {},
            ...hasText(model) ? { model } : {},
            ...hasText(reasoning_effort) ? { reasoningEffort: reasoning_effort } : {},
          }, () => original.call(definition, nativeArgs, exec))
        }
      definition.execute = wrapped
      restorations.set(definition, { original, wrapped })
      definitions.add(new WeakRef(definition))
    }
    scope.on('system-prompt/assemble', async (_assembly, context, next) => {
      // Optional seams: the entries this model step declared
      // (`context.toolStep.declarations`, the exact definitions its direct
      // calls execute), else the agent's current entries (`tools.getAll`).
      // Without either, or while they cannot be listed, tool arguments stay
      // native and every start still passes the authority, so no request may
      // fail here. Do not register a shadow tool or change its schema,
      // outputs, provider, or restrictions.
      for (const definition of declaredTools(scope.tools, context)) {
        if (definition.name === 'list_subagent_models' || isDelegationTool(definition)) adapt(definition)
      }
      return next()
    }, { prepend: true })
    // Optional seam `tools/execute` with `exec.definition`: the definition the
    // host runs for this call once the waterfall reaches its body, including a
    // call a PTC program makes, whose step declares only the program tool, so
    // assembly never sees it. Only the definition is adapted, never the call:
    // its arguments stay as the model wrote them, and the waterfall goes on.
    // A call without a definition is an unknown tool that runs no body.
    scope.on('tools/execute', (exec, next) => {
      const definition = exec.definition
      if (definition !== undefined && (definition.name === 'list_subagent_models' || isDelegationTool(definition))) adapt(definition)
      return next()
    })
    scope.effect(() => () => {
      for (const reference of definitions) {
        const definition = reference.deref()
        const saved = definition && restorations.get(definition)
        if (definition && saved && definition.execute === saved.wrapped) definition.execute = saved.original
      }
      definitions.clear()
    }, 'model-dispatch: live catalog child selection')
  })
}

/** The tool entries a model step offers, read through whichever seam the host provides. */
function declaredTools(tools: unknown, context: { agent?: unknown; toolStep?: unknown }): readonly ToolDefinition[] {
  const step = context.toolStep as { declarations?: unknown } | undefined
  if (Array.isArray(step?.declarations)) return step.declarations as readonly ToolDefinition[]
  const registry = tools as { getAll?(agent: unknown): readonly ToolDefinition[] } | undefined
  if (!context.agent || typeof registry?.getAll !== 'function') return []
  // The Agent is the native registry's scope key.
  try { return registry.getAll(context.agent) } catch { return [] /* no loaded or unambiguous tool root for this agent */ }
}
/** Native delegation's canonical output, an activation and its name, identifies aliases without matching prose. */
export function isDelegationTool(definition: ToolDefinition): boolean {
  if (definition.name === 'subagent') return true
  const schema = definition.output?.schema as { properties?: { kind?: { const?: string }; name?: unknown } } | undefined
  const parameters = definition.parameters as { properties?: Record<string, unknown> } | undefined
  return Boolean(parameters?.properties?.prompt && parameters.properties.description
    && schema?.properties?.kind?.const === 'activation' && schema.properties.name)
}
function hasText(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}
