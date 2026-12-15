import { readFileSync } from 'node:fs'
import { transform } from 'lightningcss'
import React from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  IconCheckOutlineMedium: () => null,
  IconChevronDownOutlineMedium: () => null,
  IconChevronLeftOutlineMedium: () => null,
}))
vi.mock('react-dom', () => ({ createPortal: (node: React.ReactNode) => node, flushSync: (run: () => void) => { run() } }))
vi.stubGlobal('document', { body: {}, addEventListener: vi.fn(), removeEventListener: vi.fn(), activeElement: null })
vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 900, addEventListener: vi.fn(), removeEventListener: vi.fn() })
// Favorites hold DeepSeek V4.1 Flash from two providers and gpt-oss-120b from two; recents hold each name once.
vi.stubGlobal('localStorage', {
  getItem: (key: string) => key === 'dsh-model-switch/picker-v2' ? JSON.stringify({ version: 2,
    favorites: [
      ['opencode-go', 'deepseek-v4.1-flash', 'max'], ['deepseek-official', 'deepseek-flash', 'high'], ['deepseek-official', 'deepseek-v4-pro', null],
      ['bedrock', 'openai.gpt-oss-120b-1:0', null], ['openrouter', 'openai/gpt-oss-120b', null],
    ],
    history: [['magpie', 'demo/group/grok-4.7', null], ['siliconflow', 'deepseek-ai/DeepSeek-V4.1-Flash', null], ['bedrock', 'openai.gpt-oss-120b', null]] }) : null,
  setItem: () => {},
})

import { ModelPicker, type MenuOptionControls, type ModelCatalog, type ModelPickerProps } from '../src/client/ModelPicker.tsx'
import { rowLabels } from '../src/client/model-labels.ts'
import { modelPreferences } from '../src/client/model-preferences.ts'
import { en } from '../src/client/locales.ts'
import pickerCss from '../src/client/ModelPicker.module.css'

const efforts = { efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' }
const catalog: ModelCatalog = {
  groups: [
    { id: 'magpie', name: 'Magpie', models: [{ id: 'demo/group/grok-4.7', name: "Grok 4.7 · Demo's API" }] },
    { id: 'opencode-go', name: 'OpenCode Go', models: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', reasoning: efforts }] },
    { id: 'deepseek-official', name: 'DeepSeek', models: [
      { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', reasoning: efforts },
      { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', description: 'Stronger agentic coding' },
    ] },
    { id: 'siliconflow', name: 'SiliconFlow', models: [{ id: 'deepseek-ai/DeepSeek-V4.1-Flash', name: 'deepseek-v4.1-flash' }] },
    { id: 'bedrock', name: 'Amazon Bedrock', models: [{ id: 'openai.gpt-oss-120b', name: 'gpt-oss-120b' }, { id: 'openai.gpt-oss-120b-1:0', name: 'gpt-oss-120b' }] },
    { id: 'openrouter', name: 'OpenRouter', models: [{ id: 'openai/gpt-oss-120b', name: 'GPT-OSS-120B' }] },
  ],
  failures: [],
}
const t = (key: keyof typeof en) => en[key]

/** Just enough DOM for the menu's keyboard handling: elements found and matched over the rendered tree. */
class FakeElement {
  readonly isConnected = true
  readonly dataset: Record<string, string> = {}
  readonly style: Record<string, string> = {}
  constructor(private readonly locate: () => ReactTestInstance) {}
  get node(): ReactTestInstance { return this.locate() }
  focus(): void { (document as { activeElement: unknown }).activeElement = this }
  closest(selector: string): FakeElement | null {
    for (let at: ReactTestInstance | null = this.node; at !== null; at = at.parent) if (matches(at, selector)) return wrap(at)
    return null
  }
  querySelectorAll(selector: string): FakeElement[] { return this.node.findAll(node => node !== this.node && matches(node, selector)).map(wrap) }
  querySelector(selector: string): FakeElement | null { return this.querySelectorAll(selector)[0] ?? null }
  contains(other: unknown): boolean { return other instanceof FakeElement && this.node.findAll(node => node === other.node).length > 0 }
  getBoundingClientRect() { return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 } }
  addEventListener(): void {}
  removeEventListener(): void {}
  scrollIntoView(): void {}
}
vi.stubGlobal('HTMLElement', FakeElement)
const fakes = new WeakMap<ReactTestInstance, FakeElement>()
function wrap(node: ReactTestInstance): FakeElement {
  const known = fakes.get(node)
  if (known !== undefined) return known
  const fake = new FakeElement(() => node)
  fakes.set(node, fake)
  return fake
}
/** A selector list of descendant compounds made of a tag, [attr], [attr="v"], [attr^="v"] and :not(:disabled). */
function matches(node: ReactTestInstance, selector: string): boolean {
  return selector.split(',').some(alternative => {
    const [subject, ...ancestors] = alternative.trim().split(/\s+/).reverse()
    if (!compound(node, subject!)) return false
    let at = node.parent
    for (const part of ancestors) {
      while (at !== null && !compound(at, part)) at = at.parent
      if (at === null) return false
      at = at.parent
    }
    return true
  })
}
function compound(node: ReactTestInstance, selector: string): boolean {
  if (typeof node.type !== 'string') return false
  const parts = selector.match(/^[a-z]+|\[[^\]]+\]|:not\(:disabled\)/g) ?? []
  if (parts.join('') !== selector) throw new Error(`unsupported selector ${selector}`)
  return parts.every(part => {
    if (part === ':not(:disabled)') return node.props.disabled !== true
    const attribute = part.match(/^\[([\w-]+)(?:(\^?=)"(.*)")?\]$/)
    if (attribute === null) return node.type === part
    const [, name, operator, expected] = attribute
    const value: unknown = node.props[name === 'tabindex' ? 'tabIndex' : name!]
    if (value === undefined || value === null || value === false) return false
    return operator === undefined || (operator === '=' ? String(value) === expected : String(value).startsWith(expected!))
  })
}

let tree: ReactTestRenderer | undefined
const menuNode = new FakeElement(() => tree!.root.findByProps({ role: 'dialog' }))
const searchNode = new FakeElement(() => tree!.root.findByType('input'))
afterEach(() => {
  if (tree) act(() => tree!.unmount())
  tree = undefined
  ;(document as { activeElement: unknown }).activeElement = null
})

async function open(props: Partial<ModelPickerProps> = {}) {
  await act(async () => {
    tree = create(React.createElement(ModelPicker, {
      sessionId: undefined, access: { loadCatalog: async () => catalog, currentSelection: () => undefined }, value: undefined, onChange: async () => {}, t, ...props,
    }), { createNodeMock: element => element.props.role === 'dialog' ? menuNode : element.type === 'input' ? searchNode : null })
  })
  await act(async () => { tree!.root.findAllByType('button')[0]!.props.onClick() })
}
const dialog = () => tree!.root.findByProps({ role: 'dialog' })
const section = (label: string): ReactTestInstance => tree!.root.find(node => node.type === 'section' && node.props['aria-label'] === label)
const options = (label: string) => section(label).findAll(node => node.props['data-model-option'] === true)
/** Visible text of each model row in a section: the name, then the second line when there is one. */
const rows = (label: string): string[][] => options(label)
  .map(button => button.findAll(node => node.type === 'span' && typeof node.props.children === 'string').map(node => node.props.children as string))
const search = (query: string) => { act(() => { tree!.root.findByProps({ placeholder: en.searchPlaceholder }).props.onChange({ target: { value: query } }) }) }
const headings = () => tree!.root.findAll(node => node.type === 'section').map(node => node.props['aria-label'] as string)

/** The host's Agent Teams summary as the stock option renders it: a menu item that opens its pane. */
function TeamSummary({ reportPresence, openPane, locked }: MenuOptionControls) {
  React.useEffect(() => { reportPresence(true) }, [reportPresence])
  return React.createElement('button', { type: 'button', role: 'menuitem', 'data-model-menu-pane': 'agent-team', disabled: locked, onClick: () => { openPane({ key: 'agent-team', title: 'Agent Teams' }) } }, 'Agent Teams')
}
const withTeamOption: Partial<ModelPickerProps> = {
  renderOptions: controls => React.createElement(TeamSummary, controls),
  renderPane: () => React.createElement('p', null, 'Team settings'),
}

describe('model rows', () => {
  it('show only the name under a provider heading, unless the name repeats inside that provider', async () => {
    await open()
    expect(rows('Magpie')).toEqual([["Grok 4.7 · Demo's API"]])
    expect(rows('OpenCode Go')).toEqual([['DeepSeek V4.1 Flash']])
    expect(rows('DeepSeek')).toEqual([['DeepSeek-V4.1-Flash'], ['DeepSeek-V4-Pro']])
    expect(rows('SiliconFlow')).toEqual([['deepseek-v4.1-flash']])
    expect(rows('Amazon Bedrock')).toEqual([['gpt-oss-120b', 'openai.gpt-oss-120b'], ['gpt-oss-120b', 'openai.gpt-oss-120b-1:0']])
    expect(rows('OpenRouter')).toEqual([['GPT-OSS-120B']])
  })

  it('name the provider in favorites and recents only for a name that list holds from two providers', async () => {
    await open()
    expect(rows(en.favorites)).toEqual([
      ['DeepSeek V4.1 Flash', 'OpenCode Go'],
      ['DeepSeek-V4.1-Flash', 'DeepSeek'],
      ['DeepSeek-V4-Pro'],
      ['gpt-oss-120b', 'Amazon Bedrock · openai.gpt-oss-120b-1:0'],
      ['GPT-OSS-120B', 'OpenRouter'],
    ])
    // Three other providers offer this name, but this list holds it once; the route line stays everywhere.
    expect(rows(en.recentModels)).toEqual([["Grok 4.7 · Demo's API"], ['deepseek-v4.1-flash'], ['gpt-oss-120b', 'openai.gpt-oss-120b']])
  })

  it('keep a favorite to its name once favorites hold that name from one provider', async () => {
    const official = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' }
    const openrouter = { provider: 'openrouter', model: 'openai/gpt-oss-120b' }
    modelPreferences.toggleFavorite(official)
    modelPreferences.toggleFavorite(openrouter)
    try {
      await open()
      expect(rows(en.favorites)).toEqual([['DeepSeek V4.1 Flash'], ['DeepSeek-V4-Pro'], ['gpt-oss-120b', 'openai.gpt-oss-120b-1:0']])
    } finally {
      modelPreferences.toggleFavorite(official)
      modelPreferences.toggleFavorite(openrouter)
    }
  })

  it('start every accessible name with the visible name, and put the route ids in the tooltip', async () => {
    await open()
    const [grok] = options('Magpie')
    expect(grok!.props['aria-label']).toBe("Grok 4.7 · Demo's API · Magpie")
    expect(grok!.props.title).toBe("Grok 4.7 · Demo's API · Magpie\nmagpie/demo/group/grok-4.7")
    const [, pro] = options('DeepSeek')
    expect(pro!.props['aria-label']).toBe('DeepSeek-V4-Pro · DeepSeek')
    expect(pro!.props.title).toBe('DeepSeek-V4-Pro · DeepSeek\ndeepseek-official/deepseek-v4-pro\nStronger agentic coding')
    const [, versioned] = options('Amazon Bedrock')
    expect(versioned!.props['aria-label']).toBe('gpt-oss-120b · Amazon Bedrock · openai.gpt-oss-120b-1:0')
    const favorites = section(en.favorites)
    const [chip] = favorites.findAll(node => node.props['data-effort-chip'] === true)
    expect(chip!.props['aria-label']).toBe('DeepSeek V4.1 Flash · OpenCode Go · Max')
    const stars = favorites.findAll(node => node.props['data-favorite-star'] === true).map(node => node.props['aria-label'] as string)
    expect(stars).toContain(en.unfavoriteChoice.replace('{name}', 'DeepSeek-V4-Pro · DeepSeek'))
    expect(stars).toContain(en.unfavoriteChoice.replace('{name}', 'DeepSeek V4.1 Flash · OpenCode Go · Max'))
  })

  it('show the provider and model id under the picked model in the editor', async () => {
    await open()
    act(() => { options('OpenCode Go')[0]!.props.onClick() })
    const editor = tree!.root.find(node => node.props.className === pickerCss.draftCopy)
    expect(editor.findAllByType('span').map(node => node.props.children)).toEqual(['DeepSeek V4.1 Flash · High', 'OpenCode Go · deepseek-v4.1-flash'])
  })
})

describe('model search', () => {
  it('matches every word in a name, id, description or provider, and keeps results under their provider', async () => {
    await open()
    search('agentic'); expect(headings()).toEqual(['DeepSeek'])
    search('demo/group'); expect(headings()).toEqual(['Magpie'])
    search('opencode'); expect(headings()).toEqual(['OpenCode Go'])
    search('flash'); expect(headings()).toEqual(['OpenCode Go', 'DeepSeek', 'SiliconFlow'])
    search('  FLASH   deepseek '); expect(headings()).toEqual(['OpenCode Go', 'DeepSeek', 'SiliconFlow'])
    search('opencode flash'); expect(headings()).toEqual(['OpenCode Go'])
    search('bedrock 1:0'); expect(rows('Amazon Bedrock')).toEqual([['gpt-oss-120b', 'openai.gpt-oss-120b-1:0']])
    // Each field on its own: the provider id, the provider name, and a name that differs from its id only in case.
    search('official'); expect(headings()).toEqual(['DeepSeek'])
    search('amazon'); expect(headings()).toEqual(['Amazon Bedrock'])
    search("demo's"); expect(headings()).toEqual(['Magpie'])
    search('flash pro'); expect(headings()).toEqual([])
    expect(JSON.stringify(tree!.toJSON())).toContain(en.noResults)
  })

  it('keeps each row the shape it has without a query', async () => {
    await open()
    search('gpt')
    expect(headings()).toEqual(['Amazon Bedrock', 'OpenRouter'])
    expect(rows('Amazon Bedrock')).toEqual([['gpt-oss-120b', 'openai.gpt-oss-120b'], ['gpt-oss-120b', 'openai.gpt-oss-120b-1:0']])
    // Its twin is filtered out, but the route line stays.
    search('1:0'); expect(rows('Amazon Bedrock')).toEqual([['gpt-oss-120b', 'openai.gpt-oss-120b-1:0']])
  })
})

describe('native options in the model menu', () => {
  const press = (key: string) => { act(() => { dialog().props.onKeyDown({ key, shiftKey: false, preventDefault() {}, target: document.activeElement }) }) }
  /** The focused element's accessible name, or its text. */
  const focused = (): unknown => {
    const node = (document.activeElement as FakeElement | null)?.node
    return node?.props['aria-label'] ?? node?.props.children
  }

  it('reach the native options row with ArrowUp, ArrowDown, Home and End after the model rows', async () => {
    await open(withTeamOption)
    // The first row is the first favorite; the last is the last provider's last model.
    const [first, last] = ['DeepSeek V4.1 Flash · OpenCode Go', 'GPT-OSS-120B · OpenRouter']
    searchNode.focus()
    press('ArrowUp'); expect(focused()).toBe('Agent Teams')
    press('ArrowUp'); expect(focused()).toBe(last)
    press('ArrowDown'); expect(focused()).toBe('Agent Teams')
    press('ArrowDown'); expect(focused()).toBe(first)
    press('End'); expect(focused()).toBe('Agent Teams')
    press('Home'); expect(focused()).toBe(first)
    // Left and right still walk one row: its model name, then its effort chips.
    press('ArrowRight'); expect(focused()).toBe('DeepSeek V4.1 Flash · OpenCode Go · Max')
    // In the search box, Home and End stay with the text.
    searchNode.focus(); press('Home'); expect(focused()).toBe(en.searchPlaceholder)
  })

  it('walk past a native switch option like a row, while a switch in a pane keeps its arrow keys', async () => {
    const fast = { type: 'button', role: 'switch', 'aria-checked': false, 'aria-label': 'Fast mode' }
    await open({
      renderOptions: controls => React.createElement(React.Fragment, null, React.createElement(TeamSummary, controls), React.createElement('button', fast)),
      renderPane: () => React.createElement('button', { ...fast, 'aria-label': 'Pane switch' }),
    })
    const first = 'DeepSeek V4.1 Flash · OpenCode Go'
    searchNode.focus()
    press('ArrowUp'); expect(focused()).toBe('Fast mode')
    press('ArrowUp'); expect(focused()).toBe('Agent Teams')
    press('ArrowDown'); expect(focused()).toBe('Fast mode')
    press('ArrowDown'); expect(focused()).toBe(first)
    act(() => { tree!.root.findByProps({ role: 'menuitem' }).props.onClick() })
    const paneSwitch = tree!.root.findByProps({ 'aria-label': 'Pane switch' })
    ;(document as { activeElement: unknown }).activeElement = new FakeElement(() => paneSwitch)
    const preventDefault = vi.fn()
    act(() => { dialog().props.onKeyDown({ key: 'ArrowDown', shiftKey: false, preventDefault, target: document.activeElement }) })
    expect(preventDefault).not.toHaveBeenCalled()
    expect(focused()).toBe('Pane switch')
  })

  it('sit in a menu that owns their menu items, with their errors outside it', async () => {
    let owner: MenuOptionControls | undefined
    await open({ ...withTeamOption, renderOptions: controls => { owner = controls; return React.createElement(TeamSummary, controls) } })
    const menu = () => tree!.root.find(node => node.props.className === pickerCss.nativeOptions)
    expect(menu().props).toMatchObject({ role: 'menu', 'aria-label': en.modelOptionsLabel })
    expect(menu().findByProps({ role: 'menuitem' }).props['data-model-menu-pane']).toBe('agent-team')
    act(() => { owner!.reportFailure('Could not save teamwork') })
    expect(tree!.root.findByProps({ role: 'alert' }).children).toEqual(['Could not save teamwork'])
    expect(menu().findAllByProps({ role: 'alert' })).toHaveLength(0)
  })

  it('keeps keyboard focus in the pane when a native switch disables itself to save', async () => {
    await open(withTeamOption)
    act(() => { tree!.root.findByProps({ role: 'menuitem' }).props.onClick() })
    const pane = tree!.root.find(node => node.props.className === pickerCss.pane)
    const surface = wrap(pane)
    const loseFocus = () => pane.props.onBlur({ relatedTarget: null, currentTarget: surface })
    ;(document as { activeElement: unknown }).activeElement = document.body
    loseFocus()
    await Promise.resolve()
    expect(document.activeElement).toBe(surface)
    loseFocus()
    menuNode.focus()
    await Promise.resolve()
    expect(document.activeElement).toBe(menuNode)
  })

  it('open a pane that shows only itself: no menu header, source badge or scope hint', async () => {
    await open({ ...withTeamOption, controlLabel: 'Main model', sourceLabel: 'This session', scopeHint: 'Applies only to this session.' })
    const text = () => JSON.stringify(tree!.toJSON())
    expect(tree!.root.findAllByType('header')).toHaveLength(1)
    expect(tree!.root.findAllByType('footer')).toHaveLength(1)
    act(() => { tree!.root.findByProps({ role: 'menuitem' }).props.onClick() })
    expect(tree!.root.findAllByType('header')).toHaveLength(0)
    expect(tree!.root.findAllByType('footer')).toHaveLength(0)
    expect(text()).not.toContain('This session')
    expect(text()).not.toContain('Applies only to this session.')
    expect(dialog().props['aria-label']).toBe('Main model')
    expect(tree!.root.find(node => node.props.className === pickerCss.paneTitle).children).toEqual(['Agent Teams'])
    expect(tree!.root.findByProps({ 'aria-label': en.paneBack }).type).toBe('button')
    expect(text()).toContain('Team settings')
    press('Escape')
    expect(tree!.root.findAllByType('header')).toHaveLength(1)
    expect(tree!.root.findAllByType('footer')).toHaveLength(1)
    expect(focused()).toBe('Agent Teams')
  })
})

describe('rowLabels', () => {
  const choice = (provider: string, providerName: string, model: string, name: string, description?: string) => ({ provider, providerName, model, name, ...description === undefined ? {} : { description } })

  it('treats names that differ only in case, spacing or punctuation as one name', () => {
    const a = choice('a', 'A', 'x', 'DeepSeek V4.1 Flash')
    const b = choice('b', 'B', 'y', 'deepseek-v4.1-flash')
    const c = choice('b', 'B', 'z', 'Kimi K3')
    const label = rowLabels([a, b, c])([a, b, c], true)
    expect([a, b, c].map(row => label(row).detail)).toEqual(['A', 'B', undefined])
    // Under a provider heading the provider is never needed.
    expect(rowLabels([a, b, c])([a], false)(a).detail).toBeUndefined()
  })

  it('adds the provider id when providers of one name also share a display name', () => {
    const official = choice('deepseek-official', 'DeepSeek', 'deepseek-flash', 'DeepSeek-V4.1-Flash')
    const account = choice('deepseek-account', 'DeepSeek', 'deepseek-v4.1-flash', 'DeepSeek V4.1 Flash')
    const opencode = choice('opencode-go', 'OpenCode Go', 'deepseek-v4.1-flash', 'DeepSeek V4.1 Flash')
    const label = rowLabels([official, account, opencode])([official, account, opencode], true)
    expect([official, account, opencode].map(row => label(row).detail)).toEqual(['DeepSeek (deepseek-official)', 'DeepSeek (deepseek-account)', 'OpenCode Go'])
    expect(label(account).spoken).toBe('DeepSeek V4.1 Flash · DeepSeek (deepseek-account)')
  })

  it('tells one provider’s same-name models apart by description, or by id when the description is shared', () => {
    const fast = choice('p', 'P', 'one', 'Model', 'Fast')
    const alsoFast = choice('p', 'P', 'two', 'Model', 'Fast')
    const careful = choice('p', 'P', 'three', 'Model', 'Careful')
    const bare = choice('p', 'P', 'four', 'Model')
    const all = [fast, alsoFast, careful, bare]
    // A list holding them from this provider alone needs no provider either.
    const label = rowLabels(all)(all, true)
    expect(all.map(row => label(row).detail)).toEqual(['one', 'two', 'Careful', 'four'])
    expect(label(careful).spoken).toBe('Model · P · Careful')
  })
})

/** The picker stylesheet as the bundle compiles it, with plain class names. */
const compiled = transform({
  filename: 'ModelPicker.module.css',
  code: readFileSync(new URL('../src/client/ModelPicker.module.css', import.meta.url)),
  cssModules: { pattern: '[local]' },
  minify: true,
}).code.toString()
/** Top-level rules as [prelude, body]; an at-rule's body holds its own rules. */
function rules(css: string): [string, string][] {
  const found: [string, string][] = []
  let depth = 0
  let start = 0
  let open = 0
  for (let at = 0; at < css.length; at++) {
    if (css[at] === '{' && depth++ === 0) open = at
    else if (css[at] === '}' && --depth === 0) { found.push([css.slice(start, open), css.slice(open + 1, at)]); start = at + 1 }
  }
  return found
}
function declarations(selector: string, within?: string): Record<string, string> {
  const scope = within === undefined ? compiled : rules(compiled).find(([prelude]) => prelude === within)?.[1] ?? ''
  const body = rules(scope).find(([prelude]) => prelude === selector)?.[1] ?? ''
  return Object.fromEntries(body.split(';').filter(Boolean).map(item => [item.slice(0, item.indexOf(':')), item.slice(item.indexOf(':') + 1)]))
}

describe('model list layout', () => {
  it('pins each group title on the menu’s own fill while its rows scroll, and scrolls focus clear of it', () => {
    expect(declarations('.group>.groupTitle')).toMatchObject({ position: 'sticky', 'z-index': '1', background: declarations('.menu').background })
    // The list's top padding sits inside the scroller, so a title sticks that far up to meet the scroller's edge.
    expect(declarations('.group>.groupTitle').top).toBe(`-${declarations('.groups')['padding-top']}`)
    expect(declarations('.groups')['scroll-padding-top']).toBe('26px')
  })

  it('keeps one-line rows 34px tall, and 44px on a touch screen', () => {
    expect(declarations('.option')).toMatchObject({ 'min-height': '34px', padding: '5px 8px' })
    expect(declarations('.option', '@media (pointer:coarse)')).toEqual({ 'min-height': '44px' })
  })
})
