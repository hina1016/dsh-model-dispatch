/**
 * Host seams each capability depends on, checked when the capability is used
 * or when someone asks. Nothing is polled or cached: only the last logged
 * result per capability and observed data-shape mismatches stay in memory.
 * A service method a capability cannot run safely without belongs in
 * REQUIREMENTS; optional seams are checked at their call site instead.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { CapabilityId, CapabilityReport } from './route-contract.ts'

/** Event data observed at runtime; a mismatch keeps the capability on its conservative path. */
export const COMPACTION_ID_SEAM = 'session/event compaction/start data.compactionId'
export const PLAN_APPROVED_SEAM = 'tools/result exit_plan_mode value.approved'
/**
 * The dispatch waterfall around an exit tool call. The host awaits it before
 * the next step, for a direct call and one inside a PTC program alike; an
 * approval that skips it restores the main model one step late.
 */
export const PLAN_DISPATCH_SEAM = 'tools/execute exit_plan_mode'
/**
 * How a `/plan` settled: the result kind of the execution `commands.execute`
 * resolves to, and the kind on its paired `command/done`. Without the
 * execution's kind the switch skips its switch at the command, so a bare or
 * in-turn /plan applies one step late; without the command/done kind it
 * settles the /plan from the execution instead; without both the /plan counts
 * as failed and the switch waits for the plan state to commit.
 */
export const PLAN_EXECUTE_SEAM = 'commands.execute /plan result.kind'
export const PLAN_DONE_SEAM = 'session/event command/done /plan data.kind'
/**
 * The client views of the host's plan and model-selection units, read in one
 * `getProjections` cut. A view of another shape holds every transition, so
 * the chat stays on its current model until the view reads again; it is never
 * taken for an inactive plan or for no model choice.
 */
export const PLAN_STATE_SEAM = 'sessionProjections.getProjections plan.active'
export const PLAN_SELECTION_SEAM = 'sessionProjections.getProjections modelSelection.next'
/**
 * The handle the plan boundary's registration delivers, within a bounded
 * wait. Without one the switch restores from saved routes and the session's
 * model choice only, as on a host that has not replayed the boundary.
 */
export const PLAN_BOUNDARY_SEAM = 'sessionProjections.register modelSwitchPlanBoundary'
/**
 * The parent agent on a native start spec (`spec.parent`). No child can be
 * routed without it, so a start that carries none is stopped and reported as a
 * missing seam until a readable one arrives.
 */
export const START_PARENT_SEAM = 'subagents.startActivation spec.parent'
/**
 * How a delegation backend runs its children: as local continuable Agents,
 * which the lock guards, or through its own start(). A provider that declares
 * neither means the host changed that contract; new starts stop and it is
 * reported as a missing seam until a readable provider arrives.
 */
export const PROVIDER_CONTRACT_SEAM = 'subagents provider continuable or start'
/**
 * The parent's live model choice, which follow-main children inherit. Without
 * it new follow-main starts stop and it is reported as a missing seam;
 * children that already hold a lock keep running.
 */
export const PARENT_MODEL_SEAM = 'agent.model.current'

/** `service.method` requirements; one is met when any of its alternatives exists. */
const REQUIREMENTS: Record<CapabilityId, readonly (readonly string[])[]> = {
  'model-lock': [
    ['subagents.startActivation'],
    ['subagents.getProvider'],
    ['agents.get'],
    ['sessionPersistence.stat'],
    ['llm.resolveCallConfig'],
    ['llm.listProviders'],
    ['llm.listModels'],
  ],
  // Default protection must be available whenever the planning model is applied.
  'plan-switch': [
    ['sessionController.selectModel'],
    ['agentDefaultModel.saveSelection'],
    ['sessionProjections.getProjections'],
    ['sessionProjections.register'],
  ],
}
const CAPABILITIES = Object.keys(REQUIREMENTS) as CapabilityId[]

export function degraded(report: CapabilityReport): boolean {
  return report.missing.length > 0 || report.mismatched.length > 0
}

/** The request-boundary error while the model lock cannot take effect. */
export function lockPausedMessage(missing: readonly string[]): string {
  return `Subagent dispatch is paused: DSH is missing host seams required by the model lock (${missing.join(', ')}). `
    + 'A DSH update may have changed these interfaces; update the plugin or report an issue.'
}

export class HostSeams {
  private mismatches = new Map<string, { capability: CapabilityId; pauses: boolean }>()
  private logged = new Map<CapabilityId, string>()
  constructor(private ctx: Context) {}

  /** Check one capability against the live host now. */
  check(capability: CapabilityId): CapabilityReport {
    const observed = [...this.mismatches].filter(([, miss]) => miss.capability === capability)
    const missing = [
      ...REQUIREMENTS[capability].filter(options => !options.some(seam => this.has(seam))).flat(),
      ...observed.filter(([, miss]) => miss.pauses).map(([seam]) => seam),
    ]
    const mismatched = observed.filter(([, miss]) => !miss.pauses).map(([seam]) => seam)
    const report: CapabilityReport = { capability, missing, mismatched }
    this.log(report)
    return report
  }

  /** Every degraded capability, checked now. */
  report(): CapabilityReport[] {
    return CAPABILITIES.map(capability => this.check(capability)).filter(degraded)
  }

  /**
   * Record whether the latest event or call carried the data shape a capability
   * relies on. `pauses` marks data the capability cannot work without: its
   * mismatch is reported as a missing seam, not as a conservative fallback.
   */
  observe(capability: CapabilityId, seam: string, matched: boolean, pauses = false): void {
    // Only a change is recorded and logged: matched with no mismatch, or a repeated mismatch, is a no-op.
    if (matched !== this.mismatches.has(seam)) return
    if (matched) this.mismatches.delete(seam)
    else this.mismatches.set(seam, { capability, pauses })
    this.check(capability)
  }

  private has(seam: string): boolean {
    const dot = seam.indexOf('.')
    const service = this.ctx.get(seam.slice(0, dot)) as Record<string, unknown> | undefined
    return typeof service?.[seam.slice(dot + 1)] === 'function'
  }

  /** One host log line per change, never one per check. */
  private log(report: CapabilityReport): void {
    const signature = degraded(report) ? JSON.stringify([report.missing, report.mismatched]) : ''
    if ((this.logged.get(report.capability) ?? '') === signature) return
    this.logged.set(report.capability, signature)
    if (signature) {
      this.ctx.logger?.warn(`Model switch: ${report.capability} is degraded; missing host seams: ${report.missing.join(', ') || 'none'}; `
        + `unexpected event data: ${report.mismatched.join(', ') || 'none'}`)
    } else {
      this.ctx.logger?.info(`Model switch: ${report.capability} host seams are available again`)
    }
  }
}
