import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/** The documentation conventions of docs/README.md, checked instead of described. */
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter(path => path && existsSync(resolve(ROOT, path)))
const markdown = files.filter(path => path.endsWith('.md'))
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n')
const docs = markdown.filter(path => path.startsWith('docs/') && path !== 'docs/README.md')
const STATUSES = ['现行', '候选', '历史']
const INFO_HEADER = '| 类型 | 插件版本 | 宿主 | 日期 | 状态 |'
const VERSIONED = /^docs\/(releases|verification)\/(\d+\.\d+\.\d+)-[a-z0-9.]+(?:-[a-z0-9.]+)*\.md$/

function headings(text: string): { level: number; text: string }[] {
  let fenced = false
  return text.split('\n').flatMap(line => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return [] }
    const match = fenced ? null : line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/)
    return match ? [{ level: match[1]!.length, text: match[2]! }] : []
  })
}
/** GitHub's heading anchors. */
function anchors(text: string): Set<string> {
  const seen = new Map<string, number>()
  return new Set(headings(text).map(({ text: heading }) => {
    const slug = heading.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim().toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-')
    const count = seen.get(slug) ?? 0
    seen.set(slug, count + 1)
    return count ? `${slug}-${count}` : slug
  }))
}
/** Relative link targets outside code. */
function links(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  return [...prose.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map(match => match[1]!)
    .filter(target => !/^[a-z][a-z0-9+.-]*:/i.test(target))
}
const target = (from: string, link: string) => {
  const [path = '', anchor] = link.split('#')
  return { path: path ? posix.normalize(posix.join(posix.dirname(from), decodeURIComponent(path))) : from, anchor: anchor && decodeURIComponent(anchor) }
}
/** The info table below the title: type, plugin version, host, date, status. */
function info(path: string) {
  const lines = read(path).split('\n').slice(1).filter(line => line.trim())
  const cells = (lines[2] ?? '').split('|').slice(1, -1).map(cell => cell.trim())
  return { header: lines[0], rule: lines[1], cells, backLink: lines[3] }
}

describe('documentation links', () => {
  it('resolve to files and headings that exist', () => {
    const broken = markdown.flatMap(from => links(read(from)).filter(link => {
      const { path, anchor } = target(from, link)
      if (!existsSync(resolve(ROOT, path))) return true
      return anchor !== undefined && path.endsWith('.md') && !anchors(read(path)).has(anchor)
    }).map(link => `${from} → ${link}`))
    expect(broken).toEqual([])
  })

  it('reach every document from the index docs/README.md', () => {
    if (docs.length === 0) return
    expect(markdown, 'docs/ needs its index').toContain('docs/README.md')
    const indexed = new Set(links(read('docs/README.md')).map(link => target('docs/README.md', link).path))
    expect(docs.filter(path => !indexed.has(path)), 'add these to docs/README.md').toEqual([])
  })
})

describe('documentation layout', () => {
  it('keeps documents in the folders and file names of the convention', () => {
    const misplaced = docs.filter(path => !(VERSIONED.test(path)
      || /^docs\/adr\/\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(path)
      || /^docs\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(path)))
    expect(misplaced, 'docs/<topic>.md, docs/adr/<NNNN>-<topic>.md, docs/{releases,verification}/<version>-<topic>.md').toEqual([])
  })

  it('titles release notes and reports "<version>：<topic>" and opens each document with its info table', () => {
    const wrong = docs.filter(path => !path.startsWith('docs/adr/')).flatMap(path => {
      const problems: string[] = []
      const version = path.match(VERSIONED)?.[2]
      const title = read(path).split('\n')[0] ?? ''
      if (version && !title.startsWith(`# ${version}：`)) problems.push(`title must start with "# ${version}："`)
      const { header, rule, cells, backLink } = info(path)
      if (header !== INFO_HEADER || !/^\|(-+\|){5}$/.test(rule ?? '') || cells.length !== 5) problems.push(`info table must follow the title: ${INFO_HEADER}`)
      else {
        const [type, plugin, , date, status] = cells
        if (path.startsWith('docs/releases/') && type !== '版本说明') problems.push('type must be 版本说明')
        if (path.startsWith('docs/verification/') && type !== '验证报告') problems.push('type must be 验证报告')
        if (version && plugin !== version) problems.push(`plugin version must be ${version}`)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date!)) problems.push('date must be YYYY-MM-DD')
        if (!STATUSES.includes(status!)) problems.push(`status must be one of ${STATUSES.join('、')}`)
      }
      const index = posix.relative(posix.dirname(path), 'docs/README.md')
      if (backLink !== `[← 文档索引](${index})`) problems.push(`a line [← 文档索引](${index}) must follow the info table`)
      return problems.map(problem => `${path}: ${problem}`)
    })
    expect(wrong).toEqual([])
  })

  it('gives every ADR its front matter and number', () => {
    const wrong = docs.filter(path => path.startsWith('docs/adr/')).filter(path => {
      const text = read(path)
      return !/^---\nstatus: \S+\ndate: \d{4}-\d{2}-\d{2}\n---\n/.test(text) || !text.includes(`\n# ${basename(path).slice(0, 4)} `)
    })
    expect(wrong, 'front matter (status, date) and a "# NNNN <decision>" title').toEqual([])
  })

  it('lists each release note in the index with its own date and status', () => {
    if (!markdown.includes('docs/README.md')) return
    const rows = read('docs/README.md').split('\n').filter(line => /^\| \[[^\]]+\]\(releases\//.test(line))
    const wrong = rows.flatMap(row => {
      const cells = row.split('|').slice(1, -1).map(cell => cell.trim())
      const path = target('docs/README.md', links(row)[0]!).path
      if (!existsSync(resolve(ROOT, path))) return []
      const own = info(path).cells
      return cells[1] === own[3] && cells.at(-1) === own[4] ? [] : [`${path}: index says ${cells[1]} ${cells.at(-1)}, the note says ${own[3]} ${own[4]}`]
    })
    expect(wrong).toEqual([])
  })

  it('keeps GLOSSARY.md at the repository root, where the domain-modeling skills read it', () => {
    expect(markdown.filter(path => basename(path) === 'GLOSSARY.md' && path !== 'GLOSSARY.md')).toEqual([])
  })

  it('keeps evidence such as screenshots and session logs out of the repository', () => {
    const evidence = files.filter(path => /\.(png|jpe?g|gif|webp|mov|mp4|har|jsonl|log)$/i.test(path) && statSync(resolve(ROOT, path)).isFile())
    expect(evidence, 'keep raw evidence on the local machine; name it and state its conclusion in the document').toEqual([])
  })
})

describe('README.md and README.zh.md', () => {
  const both = ['README.md', 'README.zh.md'].every(path => markdown.includes(path))
  const shape = (path: string) => {
    const text = read(path)
    return {
      headings: headings(text).map(({ level }) => level),
      code: [...text.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map(match => `${match[1]}:${match[2]!.split('\n').length}`),
      files: [...new Set(links(text).map(link => target(path, link).path).filter(file => !/^README(\.zh)?\.md$/.test(file)))].sort(),
    }
  }
  it.runIf(both)('say the same thing in both languages', () => {
    expect(shape('README.zh.md'), 'README.zh.md and README.md must change together').toEqual(shape('README.md'))
  })
})
