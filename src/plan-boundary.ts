/** Replayable plan boundary: the selection in force when the plan began, for restoration after a restart or in a fork. */
import { z } from 'zod'
import type { ModelSelectionConfig } from './shared.ts'

export const PLAN_BOUNDARY_KEY = 'modelSwitchPlanBoundary'
const selectionSchema = z.object({ provider: z.string(), model: z.string(), reasoningEffort: z.string().optional() })
const beginSchema = { selection: selectionSchema.optional(), prior: selectionSchema.optional() }
/** The selection in force when a plan began, and the one logged right before it, if any. */
export interface Begin { selection?: ModelSelectionConfig; prior?: ModelSelectionConfig }
/**
 * No approval is folded here. The host holds an approved exit only in memory
 * until its next step commits it, so after a restart, or in a fork of the
 * Session, a logged approval outlives the exit while the plan stays active.
 *
 * A plan's `main` is the selection in force when the /plan that began it
 * ran, since the switch logs the planning model before the host logs
 * plan/mode for a /plan queued during a turn. For a `/plan <message>` (or a
 * /plan with attachments) that starts its turn between turns, the switch logs
 * it right before that /plan runs, so a selection logged right before such a
 * /plan is kept as its `prior`: the plugin takes that when `main` is its own
 * planning model. A bare /plan is never switched ahead, so it keeps no prior.
 */
export interface BoundaryState {
  active: boolean
  current?: ModelSelectionConfig
  atExit?: ModelSelectionConfig
  /** The selection in force before `current`, while no other event follows the selection that set it. */
  recent?: ModelSelectionConfig
  main?: ModelSelectionConfig
  prior?: ModelSelectionConfig
  /**
   * The latest /plan command until it settles: `input` once it carried a
   * message or attachments, `begun` once the plan it selected began while it ran.
   */
  command?: Begin & { id: string; wanted: boolean; input?: boolean; begun?: boolean }
  /** The first successful /plan that selected plan mode since a plan state committed or a /plan off succeeded. */
  intent?: Begin
  /** An intent the host dropped at a fork or restore, until a model selection, a plan state or another /plan follows. */
  orphan?: Begin
  /** A turn is open: the switch never logs a selection ahead of a /plan run inside one. */
  turn?: boolean
}
interface BoundaryEvent { type: string; data: any }
const begin = (selection?: ModelSelectionConfig, prior?: ModelSelectionConfig): Begin => ({ ...selection ? { selection } : {}, ...prior ? { prior } : {} })
/** Whether an inbox change queues input from the user, as the /plan handler steers the message and attachments it carried. */
const queuesUserInput = (data: any): boolean => Array.isArray(data?.inserted) && data.inserted.some((message: any) => message?.source?.kind === 'user')
export const planBoundaryDefinition = {
  key: PLAN_BOUNDARY_KEY,
  stateVersion: 4,
  stateSchema: z.object({
    active: z.boolean(), current: selectionSchema.optional(), recent: selectionSchema.optional(), atExit: selectionSchema.optional(),
    main: selectionSchema.optional(), prior: selectionSchema.optional(),
    command: z.object({ id: z.string(), wanted: z.boolean(), input: z.boolean().optional(), begun: z.boolean().optional(), ...beginSchema }).optional(),
    intent: z.object(beginSchema).optional(),
    orphan: z.object(beginSchema).optional(),
    turn: z.boolean().optional(),
  }),
  init: (): BoundaryState => ({ active: false }),
  apply(state: BoundaryState, event: BoundaryEvent): BoundaryState {
    const { recent, ...later } = state
    const base = recent === undefined ? state : later
    if (event.type === 'session/end-seed') {
      // A fork or a restore starts a new Session object: the host kept the
      // selection a /plan queued, and any command still running, in memory.
      const { command, intent, turn: _, ...rest } = base
      return command === undefined && intent === undefined ? rest : { ...rest, ...intent ? { orphan: intent } : {} }
    }
    if (event.type === 'turn/start') return { ...base, turn: true }
    if (event.type === 'turn/end') { const { turn: _, ...rest } = base; return rest }
    if (event.type === 'command/run') {
      if (event.data.name !== 'plan' || typeof event.data.args !== 'string') return base
      const { orphan: _, ...rest } = base
      const args = event.data.args.trim()
      // Inside a turn a selection logged right before this /plan is the user's own.
      return { ...rest, command: { id: event.data.commandId, wanted: args !== 'off', ...args === '' || args === 'off' ? {} : { input: true }, ...begin(state.current, state.turn === true ? undefined : recent) } }
    }
    if (event.type === 'agent/inbox/spliced') {
      const { command } = base
      if (command === undefined || command.input === true || !queuesUserInput(event.data)) return base
      // Only attachments: from idle the handler steers them after the plan/mode it commits.
      return { ...base, command: { ...command, input: true }, ...command.begun === true && command.prior ? { prior: command.prior } : {} }
    }
    if (event.type === 'command/done') {
      const { command, intent, ...rest } = base
      if (command === undefined || command.id !== event.data.commandId) return base
      // A failed /plan selected nothing; one whose plan began already recorded it.
      // A kind of another shape counts as a success: the switch then settles
      // the /plan from what `commands.execute` returns, which this fold cannot
      // see, and may select the planning model before the host commits the
      // plan, so a fork or a restore before that commit must find the intent.
      if (command.begun === true || event.data.kind === 'error') return { ...rest, ...intent ? { intent } : {} }
      // A later successful /plan keeps the first intent, whose selection is the
      // main model, as the switch saved it when the plan was first selected.
      return command.wanted ? { ...rest, intent: intent ?? begin(command.selection, command.input ? command.prior : undefined) } : rest
    }
    if (event.type === 'plan/mode') {
      const { command, intent, main, prior, orphan: _, atExit, ...rest } = base
      // A commit of the state a /plan in flight selects settles that command;
      // the other state, an earlier selection the host held, leaves it running.
      const settled = command !== undefined && command.begun !== true && command.wanted === event.data.active
      const begins = event.data.active === true && !state.active
      // A plan its own /plan began keeps that command until it settles: the
      // handler steers its attachments only after this commit.
      const running = command === undefined || (settled && !begins) ? {} : { command: settled ? { ...command, begun: true } : command }
      // Only a plan that begins records where it began.
      if (!begins) {
        const exit = state.active && !event.data.active ? state.current : atExit
        return { ...rest, ...running, ...main ? { main } : {}, ...prior ? { prior } : {}, ...exit ? { atExit: exit } : {}, active: event.data.active }
      }
      const from = settled ? begin(command.selection, command.input ? command.prior : undefined) : intent ?? begin(state.current, recent)
      return { ...rest, ...running, ...from.selection ? { main: from.selection } : {}, ...from.prior ? { prior: from.prior } : {}, active: true }
    }
    if (event.type === 'model/selection' || event.type === 'request/header') {
      const value = event.type === 'model/selection' ? event.data : event.data.header?.config
      if (typeof value?.provider !== 'string' || typeof value?.model !== 'string') return base
      const current = { provider: value.provider, model: value.model, ...typeof value.reasoningEffort === 'string' ? { reasoningEffort: value.reasoningEffort } : {} }
      if (event.type === 'request/header') return { ...base, current }
      // A model selected since a dropped /plan supersedes it.
      const { orphan: _, ...rest } = base
      return { ...rest, current, ...state.current ? { recent: state.current } : {} }
    }
    return base
  },
}
