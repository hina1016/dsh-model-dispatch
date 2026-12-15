/** One searchable, keyboard-accessible model menu shared by every surface. */
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FC, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import type { ModelSelection, SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import { IconCheckOutlineMedium, IconChevronDownOutlineMedium, IconChevronLeftOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives'
import { sameSelection, type ModelSelectionConfig } from '../shared.ts'
import { effortOf, favoriteRows, hasFavorite, isFavorite, MAX_FAVORITES, modelKey, modelPreferences, recentRows, startingEffort, type Effort, type FavoriteChoice, type ModelPreferences, type ShortcutChip, type ShortcutRow } from './model-preferences.ts'
import type { LocaleKey } from './locales.ts'
import { followTrigger } from './menu-position.ts'
import { rowLabels } from './model-labels.ts'
import css from './ModelPicker.module.css'

/** The catalog fields this picker reads; the host owns the full shape and where it is declared. */
export interface ModelCatalog {
  groups: readonly {
    id: string
    name: string
    models: readonly {
      id: string
      name: string
      description?: string
      reasoning?: { defaultEffort?: string; efforts: readonly { id: string; name: string; description?: string }[] }
    }[]
  }[]
  failures: readonly { name: string }[]
}
export interface ModelCatalogAccess {
  loadCatalog: () => Promise<ModelCatalog>
  currentSelection: (sessionId: SessionId) => ModelSelection | undefined
}
/** Selection state and feedback a native menu option or detail pane receives. */
export interface MenuControls {
  locked: boolean
  dismiss: () => void
  reportFailure: (message: string) => void
}
/** A native option's request to show its detail pane inside this menu. */
export interface MenuPaneRef { key: string; title: string }
export interface MenuOptionControls extends MenuControls {
  openPane: (pane: MenuPaneRef) => void
  /** Whether any option is registered; each may still render nothing, and the stylesheet hides an empty group. */
  reportPresence: (present: boolean, layout?: 'menu' | 'inline') => void
  dismissForConfirmation?: () => void
}
/** A portal that keeps this package's style scope where the host isolates package styles. */
export type MenuPortal = FC<{ children?: ReactNode }>
const MenuPortalContext = createContext<MenuPortal | undefined>(undefined)
/**
 * Optional seam `useDocumentPortal`, a standard prop of slot components: the
 * pickers under a slot component mount their menus through it. Without it the
 * menus mount straight into the document body.
 */
export function MenuPortalScope({ standard, children }: { standard: object; children: ReactNode }) {
  const provide = (standard as { useDocumentPortal?: unknown }).useDocumentPortal
  // The renderer gives every slot component the same props for its lifetime, so this branch never changes.
  const portal = typeof provide === 'function' ? (provide as () => MenuPortal)() : undefined
  return <MenuPortalContext.Provider value={portal}>{children}</MenuPortalContext.Provider>
}
/** Mounts a floating layer through the enclosing scope's document portal, or straight into the body. */
export function useMenuMount(): (layer: ReactNode) => ReactNode {
  const portal = useContext(MenuPortalContext)
  return layer => {
    if (portal === undefined) return createPortal(layer, document.body)
    const Portal = portal
    return <Portal>{layer}</Portal>
  }
}
export interface ModelPickerProps {
  sessionId: SessionId | undefined
  access: ModelCatalogAccess
  value: ModelSelectionConfig | undefined
  onChange: (next: ModelSelectionConfig) => void | Promise<void>
  t: (key: LocaleKey) => string
  disabled?: boolean
  className?: string
  compact?: boolean
  placement?: 'top' | 'bottom'
  fallbackLabel?: string
  requireSession?: boolean
  /** Retained for callers: opening a picker never persists an implicit seed. */
  seed?: boolean
  /** Accessible control/menu label without another visible trigger prefix. */
  controlLabel?: string
  /** A note the trigger's tooltip adds below its label, such as why it is read-only. */
  triggerHint?: string
  /** Full-width setting control; chat chips keep their compact layout. */
  stretch?: boolean
  roleLabel?: string
  scopeHint?: string
  sourceLabel?: string
  onClear?: () => void | Promise<void>
  clearLabel?: string
  /** Main-chat native options. They are not model choices and do not alter the draft. */
  renderOptions?: (controls: MenuOptionControls) => ReactNode
  /** A native option's detail pane, shown in place of the model list until Back or Escape. */
  renderPane?: (key: string, controls: MenuControls) => ReactNode
}
const withEffort = (provider: string, model: string, effort: string | undefined): ModelSelectionConfig => ({ provider, model, ...effort === undefined ? {} : { reasoningEffort: effort } })
/** Star lighting: a short critically damped settle, skipped under reduced motion. */
function settle(element: HTMLElement | null): void {
  if (element === null || typeof element.animate !== 'function') return
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  element.animate([{ transform: 'scale(0.85)' }, { transform: 'scale(1)' }], { duration: 250, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
}
export function ModelPicker({ sessionId, access, value, onChange, t, disabled, className, placement = 'bottom', fallbackLabel, requireSession = false, roleLabel, controlLabel, triggerHint, stretch = false, scopeHint, sourceLabel, onClear, clearLabel, compact = false, renderOptions, renderPane }: ModelPickerProps) {
  const mount = useMenuMount()
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<ModelSelectionConfig | undefined>()
  const [inherit, setInherit] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [optionError, setOptionError] = useState<string | null>(null)
  const [optionsLayout, setOptionsLayout] = useState<'menu' | 'inline'>()
  const reportPresence = useCallback((present: boolean, layout: 'menu' | 'inline' = 'menu') => {
    setOptionsLayout(present ? layout : undefined)
  }, [])
  const hasOptions = renderOptions !== undefined && optionsLayout !== undefined
  const hasInlineSwitch = hasOptions && optionsLayout === 'inline'
  const interrupted = useRef<{ sessionId: SessionId; value: ModelSelectionConfig | undefined; draft: ModelSelectionConfig } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [pane, setPane] = useState<MenuPaneRef | null>(null)
  // The option that opened the pane gets focus back when the pane closes.
  const paneOpener = useRef<string | null>(null)
  const paneRef = useRef<HTMLElement>(null)
  // Favorites removed while this menu is open keep their place as hollow chips: one tap restores them.
  const [ghosts, setGhosts] = useState<readonly FavoriteChoice[]>([])
  const savingRef = useRef(false)
  const [position, setPosition] = useState({ left: 0, top: 0, height: 480 })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const starRef = useRef<HTMLSpanElement>(null)
  const loadRevision = useRef(0)
  const preferences = useSyncExternalStore(modelPreferences.subscribe, modelPreferences.getSnapshot)
  const shown = useMemo<ModelPreferences>(() => {
    const kept = ghosts.filter(item => !hasFavorite(preferences, item.provider, item.model, item.effort))
    return kept.length === 0 ? preferences : { ...preferences, favorites: [...preferences.favorites, ...kept] }
  }, [preferences, ghosts])
  const id = useId()
  const blocked = disabled || saving
  const load = (): void => {
    const revision = ++loadRevision.current
    setLoading(true); setError(null)
    void access.loadCatalog().then(next => {
      if (revision === loadRevision.current) { setCatalog(next); setLoading(false) }
    }).catch((cause: unknown) => {
      if (revision === loadRevision.current) { setError(cause instanceof Error ? cause.message : String(cause)); setLoading(false) }
    })
  }
  useEffect(() => { load(); return () => { loadRevision.current += 1 } }, [access])
  const choices = useMemo(() => catalog?.groups.flatMap(group => group.models.map(model => ({
    ...model, provider: group.id, providerName: group.name, model: model.id,
  }))) ?? [], [catalog])
  type Choice = (typeof choices)[number]
  const labels = useMemo(() => rowLabels(choices), [choices])
  const selected = choices.find(row => row.provider === value?.provider && row.model === value.model)
  const reasoning = selected?.reasoning
  const effectiveEffort = value?.reasoningEffort ?? reasoning?.defaultEffort
  const effortLabel = reasoning?.efforts.find(row => row.id === effectiveEffort)?.name ?? (effectiveEffort || undefined)
  const modelLabel = selected?.name ?? value?.model ?? fallbackLabel ?? t('triggerFallback')
  const fullLabel = [controlLabel ?? roleLabel, modelLabel, effortLabel].filter(Boolean).join(' · ')
  const draftModel = choices.find(row => row.provider === draft?.provider && row.model === draft.model)
  const draftReasoning = draftModel?.reasoning
  // The editor names the exact combination the star saves.
  const draftEffortName = draft !== undefined && draftReasoning !== undefined && draftReasoning.efforts.length > 0
    ? draftReasoning.efforts.find(level => level.id === draft.reasoningEffort)?.name ?? draft.reasoningEffort ?? t('effortDefault')
    : undefined
  const draftTitle = [draftModel?.name ?? draft?.model, draftEffortName].filter(Boolean).join(' · ')
  const draftFavorite = draft !== undefined && isFavorite(preferences, draft)
  const favoritesFull = !draftFavorite && preferences.favorites.length >= MAX_FAVORITES
  // Applying an untouched draft would silently pin an inherited route, so Apply waits for a change.
  const unchanged = !inherit && sameSelection(draft, value)
  const close = (focus = false): void => {
    if (savingRef.current) return
    setOpen(false); setPane(null); if (focus) triggerRef.current?.focus()
  }
  const dismissForConfirmation = (): void => {
    if (sessionId && draft && !unchanged) interrupted.current = { sessionId, value, draft }
    close(true)
  }
  const toggleMenu = (): void => {
    if (open) { close(); return }
    const previous = interrupted.current
    interrupted.current = null
    const next = previous && previous.sessionId === sessionId && sameSelection(previous.value, value) ? previous.draft : value
    setDraft(next === undefined ? undefined : { ...next })
    setQuery(''); setInherit(false); setError(null); setNotice(null); setOptionError(null)
    setAnnouncement(''); setGhosts([]); setPane(null); setOpen(true); load()
  }
  const leavePane = (): void => { paneOpener.current = pane?.key ?? null; setPane(null) }
  useLayoutEffect(() => {
    if (pane !== null) {
      // A pane places its own initial focus; otherwise the pane surface takes it.
      if (!paneRef.current?.contains(document.activeElement)) paneRef.current?.focus()
      return
    }
    const key = paneOpener.current
    paneOpener.current = null
    if (key !== null) menuRef.current?.querySelector<HTMLElement>(`[data-model-menu-pane=${JSON.stringify(key)}]`)?.focus()
  }, [pane])
  useLayoutEffect(() => {
    if (!open) return
    // The first placement runs inside this effect. Later ones come from a
    // scroll or resize frame and commit at once, so a moving trigger is never
    // painted a frame ahead of its menu, nor flipped over by a stale position.
    let starting = true
    const stop = followTrigger({
      trigger: () => triggerRef.current,
      menu: () => menuRef.current,
      placement,
      place: ({ upwards, ...next }) => {
        // Menu occupies only its contents; translateY preserves bottom anchoring.
        if (starting) setPosition(next)
        else flushSync(() => { setPosition(next) })
        if (menuRef.current) menuRef.current.dataset.upwards = String(upwards)
      },
      close,
    })
    starting = false
    searchRef.current?.focus()
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', outside)
    return () => { stop(); document.removeEventListener('pointerdown', outside) }
  }, [open, placement])
  useEffect(() => { if (disabled && !saving) close() }, [disabled, saving])
  const commit = (action: () => void | Promise<void>, next?: ModelSelectionConfig): void => {
    if (blocked || savingRef.current) return
    savingRef.current = true
    setSaving(true); setError(null)
    void Promise.resolve().then(action).then(() => {
      if (next) modelPreferences.remember(next)
      savingRef.current = false
      setSaving(false); close(true)
    }).catch((cause: unknown) => { savingRef.current = false; setSaving(false); setError(cause instanceof Error ? cause.message : String(cause)) })
  }
  /** A model name: keep the effort already chosen for it here, else its last applied effort, else the default. */
  const pick = (row: Choice): void => {
    if (blocked) return
    const current = inherit ? value : draft
    const next = current?.provider === row.provider && current.model === row.model
      ? { ...current }
      : value?.provider === row.provider && value.model === row.model
        ? { ...value }
        : withEffort(row.provider, row.model, startingEffort(preferences, row))
    setDraft(next); setInherit(false); setNotice(null)
  }
  /** An effort chip: exactly that combination, or the default when the saved effort is gone. */
  const pickChip = (row: Choice, chip: ShortcutChip): void => {
    if (blocked) return
    if (chip.stale) {
      setDraft(withEffort(row.provider, row.model, row.reasoning?.defaultEffort))
      setNotice(t('staleEffort').replace('{effort}', chip.name))
    } else {
      setDraft(withEffort(row.provider, row.model, chip.effort ?? undefined))
      setNotice(null)
    }
    setInherit(false)
  }
  /** One star toggle for the editor, chip badges, and model-only rows; a removal leaves a restorable placeholder. */
  const toggleChoice = (provider: string, model: string, effort: Effort, title: string, star: HTMLElement | null): void => {
    const adding = !hasFavorite(preferences, provider, model, effort)
    if (!modelPreferences.toggleFavorite(withEffort(provider, model, effort ?? undefined))) return
    const same = (item: FavoriteChoice): boolean => item.provider === provider && item.model === model && item.effort === effort
    setGhosts(current => adding ? current.filter(item => !same(item)) : [...current.filter(item => !same(item)), { provider, model, effort }])
    setAnnouncement(t(adding ? 'favoriteAdded' : 'favoriteRemoved').replace('{name}', title))
    if (adding) settle(star)
  }
  const toggleFavorite = (): void => {
    if (draft === undefined || draftModel === undefined) return
    toggleChoice(draft.provider, draft.model, effortOf(draft), draftTitle, starRef.current)
  }
  const apply = (): void => {
    if (inherit && onClear !== undefined) commit(onClear)
    else if (!unchanged && draft !== undefined && draftModel !== undefined) commit(() => onChange(draft), draft)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') { event.preventDefault(); if (pane) leavePane(); else close(true); return }
    if (event.key === 'Tab') {
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('input, button:not(:disabled), [role="switch"][tabindex="0"]') ?? [])
      const at = items.indexOf(document.activeElement as HTMLElement)
      if ((!event.shiftKey && at === items.length - 1) || (event.shiftKey && at === 0)) {
        event.preventDefault(); items[event.shiftKey ? items.length - 1 : 0]?.focus()
      }
      return
    }
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const row = active?.closest('[data-model-row]')
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // Left/right walks one row: its model name, then its effort chips.
      if (!row) return
      const items = Array.from(row.querySelectorAll<HTMLButtonElement>('[data-model-option]:not(:disabled), [data-effort-chip]:not(:disabled)'))
      const at = items.indexOf(active as HTMLButtonElement)
      if (at < 0) return
      event.preventDefault()
      items[event.key === 'ArrowRight' ? Math.min(at + 1, items.length - 1) : Math.max(at - 1, 0)]?.focus()
      return
    }
    // A switch in a pane keeps its keys; one among the menu's native options is walked past like a row.
    if (active?.closest('[role="switch"]') && pane) return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    if (event.target === searchRef.current && ['Home', 'End'].includes(event.key)) return
    event.preventDefault()
    // Native options' menu items follow the model rows, as they follow the cells of the host's own menu.
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[data-model-option]:not(:disabled), [role="menu"] [role^="menuitem"]:not(:disabled), [data-model-options] [role="switch"]:not(:disabled)') ?? [])
    const at = items.indexOf((row?.querySelector('[data-model-option]') ?? active) as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (at + 1) % items.length : at <= 0 ? items.length - 1 : at - 1
    items[next]?.focus()
  }
  const normalized = query.trim().toLocaleLowerCase()
  // Each word of the query may match a different field: "bedrock 120b" finds that provider's model.
  const words = normalized.split(/\s+/).filter(Boolean)
  const visible = choices.filter(row => {
    const text = [row.name, row.model, row.description ?? '', row.providerName, row.provider].join('\n').toLocaleLowerCase()
    return words.every(word => text.includes(word))
  })
  const plain = (rows: readonly Choice[]): ShortcutRow<Choice>[] => rows.map(choice => ({ choice, chips: [] }))
  // Search keeps the provider headings, so one-line rows still show where each match belongs.
  const byProvider = (rows: readonly Choice[]) => catalog?.groups.map(group => ({ id: `provider:${group.id}`, label: group.name, shortcut: false, rows: plain(rows.filter(row => row.provider === group.id)) })) ?? []
  const sections = (normalized ? byProvider(visible) : [
    { id: 'favorites', label: t('favorites'), shortcut: true, rows: favoriteRows(shown, choices, t('effortDefaultShort')) },
    { id: 'recent', label: t('recentModels'), shortcut: true, rows: recentRows(shown, choices, t('effortDefaultShort')) },
    ...byProvider(choices),
  ]).map(section => ({ ...section, labelOf: labels(section.rows.map(item => item.choice), section.shortcut) }))
  const draftEffort = draft === undefined ? undefined : effortOf(draft)
  if (requireSession && sessionId === undefined) return <p className={css.muted}>{t('noSession')}</p>
  return (
    <div className={[css.root, compact ? css.compact : undefined, stretch ? css.stretch : undefined, className].filter(Boolean).join(' ')}>
      <button ref={triggerRef} type="button" className={css.trigger} aria-label={fullLabel} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} title={triggerHint ? `${fullLabel}\n${triggerHint}` : fullLabel} disabled={blocked} onClick={toggleMenu}>
        {roleLabel && <span className={css.role}>{roleLabel}</span>}
        <span className={css.triggerLabel}>{modelLabel}</span>
        {effortLabel && <span className={css.triggerEffort}>{effortLabel}</span>}
        <IconChevronDownOutlineMedium className={css.chevron} />
      </button>
      {open && mount(
        <div ref={menuRef} id={id} role="dialog" aria-modal="true" aria-label={controlLabel ?? roleLabel ?? t('menuAria')} className={hasOptions ? `${css.menu} ${css.menuWithNativeOptions}` : css.menu} style={{ left: position.left, top: position.top, maxHeight: position.height }} onKeyDown={onKeyDown}>
          {/* Like the host's own pane, an open pane shows only its back row, title and body. */}
          {!pane && <header className={css.menuHeader}>
            <span>{controlLabel ?? roleLabel ?? t('menuAria')}</span>
            {sourceLabel && <span className={css.source}>{sourceLabel}</span>}
          </header>}
          {pane ? <section ref={paneRef} className={css.pane} aria-label={pane.title} tabIndex={-1} onBlur={event => {
            if (event.relatedTarget !== null) return
            const surface = event.currentTarget
            queueMicrotask(() => {
              if (surface.isConnected && document.activeElement === document.body) surface.focus({ preventScroll: true })
            })
          }}>
            <div className={css.paneHeader}>
              <button type="button" className={css.paneBack} aria-label={t('paneBack')} title={t('paneBack')} onClick={leavePane}><IconChevronLeftOutlineMedium /></button>
              <span className={css.paneTitle}>{pane.title}</span>
            </div>
            <div className={css.paneBody}>{renderPane?.(pane.key, { locked: blocked, dismiss: () => { close(true) }, reportFailure: setOptionError })}</div>
            {optionError && <p className={css.optionError} role="alert">{optionError}</p>}
          </section> : <>
            <input ref={searchRef} className={css.search} value={query} onChange={event => { setQuery(event.target.value) }} placeholder={t('searchPlaceholder')} aria-label={t('searchPlaceholder')} />
            {error && <div className={css.error} role="alert"><span>{error}</span><button type="button" className={css.retry} onClick={load}>{t('retry')}</button></div>}
            {catalog && value && !selected && !loading && <div className={css.warning} role="alert">{t('routeMissing')} ({value.provider}/{value.model})</div>}
            {catalog?.failures.length ? <div className={css.warning}>{t('catalogPartial')}: {catalog.failures.map(row => row.name).join(', ')}</div> : null}
            <div className={css.groups} aria-busy={loading || saving}>
              {loading && !catalog && <div className={css.status}>{t('statusLoading')}</div>}
              {sections.filter(section => section.rows.length).map(section => <section className={css.group} key={section.id} aria-label={section.label}>
                <h4 className={css.groupTitle}>{section.label}</h4>
                {section.rows.map(({ choice: row, chips, modelFavorite }) => {
                  const current = !inherit && row.provider === draft?.provider && row.model === draft.model
                  const favorites = section.id === 'favorites'
                  /** The badge star for one saved combination: filled while saved, hollow once removed in this menu. */
                  const star = (effort: Effort, title: string, className: string | undefined) => {
                    const saved = hasFavorite(preferences, row.provider, row.model, effort)
                    const label = t(saved ? 'unfavoriteChoice' : 'favoriteChoice').replace('{name}', title)
                    const full = !saved && preferences.favorites.length >= MAX_FAVORITES
                    return <button type="button" tabIndex={-1} data-favorite-star className={className} aria-pressed={saved} aria-label={label} title={full ? t('favoritesFull') : label} disabled={full} onClick={event => { toggleChoice(row.provider, row.model, effort, title, event.currentTarget.firstElementChild as HTMLElement | null) }}>
                      <span className={css.star} aria-hidden="true">{saved ? '★' : '☆'}</span>
                    </button>
                  }
                  // Delete or Backspace on a focused favorite toggles it, as in a macOS token field.
                  const removeKey = (effort: Effort, title: string) => (event: KeyboardEvent<HTMLButtonElement>): void => {
                    if (!favorites || (event.key !== 'Delete' && event.key !== 'Backspace')) return
                    event.preventDefault()
                    toggleChoice(row.provider, row.model, effort, title, null)
                  }
                  const modelGhost = modelFavorite === true && !hasFavorite(preferences, row.provider, row.model, null)
                  // One line, the name; a second only when the name alone is ambiguous in this list.
                  const rowLabel = section.labelOf(row)
                  return <div className={css.modelRow} key={modelKey(row)} data-model-row data-ghost={favorites && modelGhost ? 'true' : undefined}>
                    <button type="button" data-model-option className={[css.option, current ? css.selected : ''].filter(Boolean).join(' ')} aria-pressed={current} aria-label={rowLabel.spoken} disabled={blocked} title={rowLabel.title} onClick={() => { pick(row) }} onKeyDown={favorites && modelFavorite ? removeKey(null, rowLabel.spoken) : undefined}>
                      <span className={css.optionCopy}><span className={css.modelName}>{row.name}</span>{rowLabel.detail && <span className={css.description}>{rowLabel.detail}</span>}</span>
                      {current && <IconCheckOutlineMedium className={css.check} />}
                    </button>
                    {favorites && modelFavorite && star(null, rowLabel.spoken, css.rowStar)}
                    {chips.length > 0 && <div className={css.rowChips}>
                      {chips.map(chip => {
                        const label = `${rowLabel.spoken} · ${chip.name}`
                        const ghost = favorites && !hasFavorite(preferences, row.provider, row.model, chip.effort)
                        return <span key={chip.effort ?? '\u0000default'} className={css.chipWrap} data-ghost={ghost ? 'true' : undefined}>
                          <button type="button" data-effort-chip data-stale={chip.stale ? 'true' : undefined} className={[css.effort, css.rowChip].join(' ')} aria-pressed={current && !chip.stale && draftEffort === chip.effort} aria-label={chip.stale ? `${label} · ${t('staleEffortChip')}` : label} aria-keyshortcuts={favorites ? 'Delete' : undefined} title={chip.stale ? t('staleEffortChip') : label} disabled={blocked} onClick={() => { pickChip(row, chip) }} onKeyDown={removeKey(chip.effort, label)}>{chip.name}</button>
                          {favorites && star(chip.effort, label, css.chipStar)}
                        </span>
                      })}
                    </div>}
                  </div>
                })}
              </section>)}
              {!loading && visible.length === 0 && <div className={css.empty}>{t(normalized ? 'noResults' : 'emptyModels')}</div>}
            </div>
            {/* Native options render menu items, which a menu owns as in the host's own menu; their errors stay outside it. */}
            {renderOptions && <div data-model-options className={hasOptions ? css.nativeOptions : undefined} role={hasOptions ? hasInlineSwitch ? 'group' : 'menu' : undefined} aria-label={hasOptions ? t('modelOptionsLabel') : undefined}>
              {renderOptions({ locked: blocked, dismiss: () => { close(true) }, dismissForConfirmation, reportFailure: setOptionError, reportPresence, openPane: next => { setOptionError(null); setPane(next) } })}
            </div>}
            {renderOptions && hasOptions && optionError && <p className={css.optionError} role="alert">{optionError}</p>}
            {onClear && <button className={css.clear} type="button" aria-pressed={inherit} disabled={blocked} onClick={() => { setInherit(true); setNotice(null) }}>{clearLabel ?? t('modeFollow')}{inherit && <IconCheckOutlineMedium className={css.check} />}</button>}
            <div className={css.selectionEditor}>
              <div className={css.draftSummary}>
                <div className={css.draftCopy}>
                  <span className={css.modelName}>{inherit ? clearLabel ?? t('modeFollow') : draft === undefined ? t('triggerFallback') : draftTitle}</span>
                  {/* Touch screens have no tooltips, so the id stays visible here after picking. */}
                  {!inherit && draftModel && <span className={css.description}>{`${draftModel.providerName} · ${draftModel.model}`}</span>}
                </div>
                {!inherit && draft && draftModel && <button type="button" className={css.favoriteToggle} aria-pressed={draftFavorite} aria-label={t(draftFavorite ? 'unfavoriteChoice' : 'favoriteChoice').replace('{name}', draftTitle)} title={favoritesFull ? t('favoritesFull') : t(draftFavorite ? 'unfavoriteChoice' : 'favoriteChoice').replace('{name}', draftTitle)} disabled={favoritesFull} onClick={toggleFavorite}>
                  <span ref={starRef} className={css.star} aria-hidden="true">{draftFavorite ? '★' : '☆'}</span>
                </button>}
              </div>
              {notice && !inherit && <p className={css.notice} role="status">{notice}</p>}
              {!inherit && draftModel && (draftReasoning && draftReasoning.efforts.length > 0 ? <section className={css.effortSection} aria-label={t('effortLabel')}>
                <span className={css.groupTitle}>{t('effortLabel')}</span>
                <div className={css.efforts}>
                  {[{ id: undefined, name: t('effortDefault'), description: undefined }, ...draftReasoning.efforts].map(level => <button key={level.id ?? 'default'} type="button" className={css.effort} aria-pressed={draft?.reasoningEffort === level.id} disabled={blocked} title={level.description} onClick={() => {
                    if (draft === undefined) return
                    setDraft(withEffort(draft.provider, draft.model, level.id)); setNotice(null)
                  }}>{level.name}</button>)}
                </div>
              </section> : <p className={css.effortUnavailable}>{t('emptyEfforts')}</p>)}
              <div className={css.confirmActions}>
                {hasInlineSwitch && unchanged && !saving
                  ? <button type="button" className={css.cancel} onClick={() => { close(true) }}>{t('done')}</button>
                  : <>
                    <button type="button" className={css.cancel} disabled={saving} onClick={() => { close(true) }}>{t('cancel')}</button>
                    <button type="button" className={hasInlineSwitch ? `${css.apply} ${css.applyModel}` : css.apply} disabled={blocked || unchanged || !(inherit ? onClear !== undefined : draftModel !== undefined)} onClick={apply}>{saving ? t('statusSaving') : t(hasInlineSwitch ? 'applyModel' : 'applySelection')}</button>
                  </>}
              </div>
            </div>
          </>}
          <span className={css.visuallyHidden} role="status" aria-live="polite">{announcement}</span>
          {scopeHint && !pane && <footer className={css.scopeHint}>{scopeHint}</footer>}
        </div>,
      )}
    </div>
  )
}
