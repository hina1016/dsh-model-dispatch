import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { LocaleKey } from './locales.ts'
import css from './ModelPicker.module.css'

interface TeamworkSwitchProps {
  enabled: boolean
  locked: boolean
  confirmDisable: boolean
  requestDisableConfirmation: () => void
  selectTeamMode: (enabled: boolean) => Promise<string | null>
  team: Translate
  t: (key: LocaleKey) => string
}

export function TeamworkSwitch({ enabled, locked, confirmDisable, requestDisableConfirmation, selectTeamMode, team, t }: TeamworkSwitchProps) {
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const row = useRef<HTMLDivElement>(null)
  const descriptionId = useId()
  const title = team('command.title')
  const description = team('mode.description')
  const needsConfirmation = enabled && confirmDisable
  useLayoutEffect(() => {
    if (!pending && row.current && document.activeElement === row.current) {
      row.current.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [pending])
  const change = async (next: boolean): Promise<void> => {
    if (locked || pending) return
    if (!next && needsConfirmation) {
      requestDisableConfirmation()
      return
    }
    if (row.current?.contains(document.activeElement)) row.current.focus({ preventScroll: true })
    setFailure(null)
    setPending(true)
    try {
      setFailure(await selectTeamMode(next))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      setPending(false)
    }
  }
  return <>
    <div ref={row} className={css.teamRow} tabIndex={-1} aria-busy={pending}>
      <span className={css.teamLabel}>{title}</span>
      <span id={descriptionId} className={css.teamHint}>
        {pending ? t('statusSaving') : t(needsConfirmation ? 'teamConfirmOff' : 'teamImmediate')}
        <span className={css.visuallyHidden}> {description}</span>
      </span>
      <Switch className={css.teamToggle} checked={enabled} disabled={locked || pending} label={title} describedBy={descriptionId} title={description} onChange={change} />
    </div>
    {failure !== null && <p role="alert" className={css.optionError}>{team('mode.failed', { message: failure })}</p>}
  </>
}
