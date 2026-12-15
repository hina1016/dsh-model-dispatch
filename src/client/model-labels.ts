/** How picker rows name a model so that no two rows in one list read the same. */
export interface LabelChoice {
  readonly provider: string
  readonly providerName: string
  readonly model: string
  readonly name: string
  readonly description?: string
}
export interface RowLabel {
  /** Second line under the name; present only when the name alone is ambiguous where the row is shown. */
  readonly detail?: string
  /** Accessible name of every control in the row: the name, its provider, and the route when the name repeats inside one provider. */
  readonly spoken: string
  /** Tooltip: name and provider, the route ids, then the description. */
  readonly title: string
}

/** Names compare without case, spacing or punctuation, so "DeepSeek-V4.1-Flash" and "DeepSeek V4.1 Flash" clash. */
const nameKey = (name: string): string => name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || name

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const group = groups.get(key(row))
    if (group === undefined) groups.set(key(row), [row])
    else group.push(row)
  }
  return groups
}

/**
 * Labels for one catalog. A name that repeats inside one provider shows its
 * route wherever the row appears; the whole catalog decides this, so a row
 * keeps its shape while a search narrows the list. Call the result with the
 * rows of one list and whether that list mixes providers (favorites, recents):
 * there a name the list holds from more than one provider also shows its
 * provider. Rows under a provider heading never need it.
 */
export function rowLabels<T extends LabelChoice>(choices: readonly T[]): (rows: readonly T[], mixed: boolean) => (row: T) => RowLabel {
  const twins = groupBy(choices, row => JSON.stringify([row.provider, nameKey(row.name)]))
  const route = (row: T): string | undefined => {
    const same = twins.get(JSON.stringify([row.provider, nameKey(row.name)])) ?? []
    if (same.length < 2) return undefined
    // The description, unless another of them has the same one: then the id is what tells them apart.
    return row.description && same.filter(twin => twin.description === row.description).length === 1 ? row.description : row.model
  }
  return (rows, mixed) => {
    const named = mixed ? groupBy(rows, row => nameKey(row.name)) : new Map<string, T[]>()
    return row => {
      const others = (named.get(nameKey(row.name)) ?? []).filter(other => other.provider !== row.provider)
      // Providers that share a display name add their id, so the rows still differ.
      const provider = others.length === 0 ? undefined
        : others.some(other => nameKey(other.providerName) === nameKey(row.providerName)) ? `${row.providerName} (${row.provider})` : row.providerName
      const path = route(row)
      const detail = [provider, path].filter(Boolean).join(' · ')
      return {
        ...detail === '' ? {} : { detail },
        spoken: [row.name, provider ?? row.providerName, path].filter(Boolean).join(' · '),
        title: [`${row.name} · ${row.providerName}`, `${row.provider}/${row.model}`, row.description].filter(Boolean).join('\n'),
      }
    }
  }
}
