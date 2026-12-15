/**
 * Where src/ depends on a host member that the installed DSH declarations mark
 * @deprecated, type-checked as each tsconfig compiles it; the rule itself is in
 * tests/repo-rules.spec.ts. Each entry is `file:line`, what is there and the
 * member it depends on (a seam, an event or a session event type by its name);
 * when the host value came from outside the reported expression, the entry adds
 * where from. Entries are sorted by file and line. For each member reported,
 * the check also returns what the host's @deprecated tags on it say, with the
 * package that declares it.
 *
 * Host declarations: each tsconfig's program loads every package installed
 * under node_modules/@deepseek-ai through its main types entry, also one src/
 * imports nowhere, with the module augmentations those files make.
 *
 * Reported:
 * - a read, call or destructuring of such a member, and everything TypeScript
 *   reports as 6385/6387 against a host declaration;
 * - a cast of a host value to a face (a type whose member of that name is
 *   declared in src/, so not `Record<'stateOf', F>`) that names one, also
 *   when a later cast hides it (`as Face as any`), and a host value passed,
 *   assigned or returned where such a face is expected, a JSX attribute
 *   included;
 * - a read or destructuring of one through a face or an `any` that a host
 *   value reaches, also in a nested pattern (`const { a: { b } } = value`,
 *   `({ a: { b } } = value)`);
 * - a seam that resolves to one through the host's `Context` or `Events`: an
 *   entry of REQUIREMENTS in src/host-seams.ts (each of its alternatives,
 *   also a list of them held in a constant or spread in), a `*_SEAM`
 *   constant, or a value passed for a parameter named `seam`; a seam that
 *   starts with `session/event ` is also checked by its second word against
 *   the session event types below;
 * - a listener on a deprecated event, registered by calling a member named
 *   `on` or `once`, unless the rule allows that event in that file: then each
 *   listener there is reported once the file has more than the allowance
 *   counts;
 * - a comparison that can hold for a deprecated session event type, a key of
 *   any host interface named `SessionEventMap` (`event.type === 'x'`): `===`,
 *   `!==`, `==`, `!=`, or a `case` against its `switch`, holding for a type
 *   both sides can be or, where one side has no string literal (`any`, a
 *   `string`), for a type the other side names, unless that side's own type
 *   is a union of literals, as `event.type` is.
 * A host value reaches an expression through parentheses, `as`, `<T>`, `!`,
 * `satisfies`, `??`, `||`, `&&`, `,`, `?:`, `=`, `??=`, `||=` and `&&=`; a
 * variable's, property's or parameter's initializer, and each value src/
 * assigns to it with `=`, `??=`, `||=` or `&&=` (`name = value`,
 * `this.name = value`, `object.name ??= value`); a name destructured from an
 * object, an object rest element included, and that name's default
 * (`const { registry = value } = deps`); a member read from a host value
 * (`a.b`, `a['b']`); a member read or destructured from a value whose type
 * src/ declares, from what src/ gives that member (`deps.registry` after
 * `const deps = { registry: value }`, `options.registry` where a call passes
 * `{ registry: value }`, `const { registry } = this`); `ctx.get(name)`; and a
 * parameter of a function declared in src/, from the arguments of the calls in
 * src/ that TypeScript resolves to that function or to one of its overloads
 * (not a rest parameter). A member, event, seam, service or session event type
 * name is read from its string literal type, or from the string literals that
 * reach it the same ways, a property of an object or class declared in src/
 * included (`NAMES.event`, `NAMES['event']`), and from each element of an
 * array literal or a spread that reaches it.
 * The trace is flow-insensitive: a variable or parameter carries every value
 * any assignment or call in src/ gives it, and an expression whose type is a
 * union of string literals is each of them. So a shared helper that gets a
 * host value at one call and the name `stateOf` at another, or one typed with
 * every event name, is reported too, and a listener is matched by the name
 * of the method it calls, on any object.
 *
 * Not covered:
 * - a host value that reaches a face or an `any` any other way: through a
 *   call's or a getter's result (but `ctx.get`), `await`, a parameter of a
 *   function src/ calls only in ways TypeScript does not resolve to it (a
 *   callback given to `forEach` or `then`, a function called through a wider
 *   type, a component rendered with JSX: its props are not traced from the
 *   attributes), an array (an element, a spread, array destructuring, a rest
 *   parameter), a Map, a Promise or another container, or an assignment to
 *   `object['name']` or by destructuring;
 * - a member, event, seam, service or session event type name built at
 *   runtime or typed `string` with no literal reaching it (`obj[key]`,
 *   `'agent/' + kind`), and reflection (`Reflect.get`, `Object.entries`,
 *   `Object.assign`);
 * - a seam named anywhere else, a listener registered any other way, such as
 *   through `on` taken off its object (`const { on } = ctx`) or called with
 *   `.call`, and a deprecated event or session event that src/ emits or
 *   appends (`emit`, `parallel`, `serial`, `bail`, `waterfall`, `append`)
 *   rather than listens to or compares;
 * - a session event type tested any other way than the comparisons above
 *   (`types.includes(event.type)`, a lookup table keyed by type, a seam that
 *   names it first), a comparison whose only literal side is itself a union
 *   (`(event as any).type === (flag ? OLD : 'x')`), and a session event
 *   type only some of whose host declarations carry @deprecated;
 * - a member only some of whose host declarations carry @deprecated, except
 *   where TypeScript reports it or a call resolves to a deprecated overload;
 * - files outside src/ (tests/, scripts/), and declarations other than those
 *   of the packages installed under node_modules/@deepseek-ai and the files
 *   their main types entries reach: not DSH_TEST_MODULE_ROOT, not a file only
 *   a subpath export (`@deepseek-ai/x/client`) leads to, and not packages
 *   nested inside a host package, such as its own zod.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const repoPath = (fileName: string) => relative(ROOT, fileName).split(sep).join('/')
const inSource = (node: ts.Node) => repoPath(node.getSourceFile().fileName).startsWith('src/')
/** A declaration file of a DSH package itself. TypeScript names files with `/` on every platform. */
function hostFile(fileName: string): boolean {
  const at = fileName.lastIndexOf('/node_modules/')
  return at >= 0 && fileName.startsWith('/node_modules/@deepseek-ai/', at)
}
const fromHost = (declaration: ts.Node) => hostFile(declaration.getSourceFile().fileName)
const deprecationTags = (declaration: ts.Node) => ts.getJSDocTags(declaration).filter(tag => tag.tagName.text === 'deprecated')
const markedDeprecated = (declaration: ts.Node) => deprecationTags(declaration).length > 0
/** A host member whose every host declaration carries @deprecated. */
function deprecatedMember(symbol: ts.Symbol | undefined): symbol is ts.Symbol {
  const declarations = (symbol?.declarations ?? []).filter(fromHost)
  return declarations.length > 0 && declarations.every(markedDeprecated)
}
/** What a host @deprecated tag says, after the package that declares it: `@deepseek-ai/dsh-session: Use events.` */
function tagNote(fileName: string, tag: ts.JSDocTag): string {
  const pkg = fileName.slice(fileName.lastIndexOf('/node_modules/') + '/node_modules/'.length).split('/').slice(0, 2).join('/')
  return `${pkg}: ${ts.getTextOfJSDocComment(tag.comment)?.replace(/\s+/g, ' ').trim() || '(the tag has no text)'}`
}
/** What the @deprecated tags on these declarations say, for those the host declares. */
const notesOf = (declarations: readonly ts.Node[] = []) =>
  declarations.filter(fromHost).flatMap(declaration => deprecationTags(declaration).map(tag => tagNote(declaration.getSourceFile().fileName, tag)))
const collect = (map: Map<string, Set<string>>, key: string, values: readonly string[]) => {
  if (values.length > 0) map.set(key, new Set([...map.get(key) ?? [], ...values]))
}
function visit(node: ts.Node, each: (node: ts.Node) => void): void {
  each(node); ts.forEachChild(node, child => visit(child, each))
}
type Wrapper = ts.ParenthesizedExpression | ts.AsExpression | ts.TypeAssertion | ts.NonNullExpression | ts.SatisfiesExpression
const wrapper = (node: ts.Node): node is Wrapper => ts.isParenthesizedExpression(node) || ts.isAsExpression(node)
  || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node)
const cast = (node: ts.Node): node is ts.AsExpression | ts.TypeAssertion => ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)
/** `=` and the logical assignments. */
const ASSIGNMENTS = new Set([ts.SyntaxKind.EqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken])
/** Binary operators whose result can be their left operand while it is an object. */
const LEFT_RESULT = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken])
/** Binary operators whose result can be their right operand. */
const RIGHT_RESULT = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.CommaToken, ...ASSIGNMENTS])
/** The comparisons a session event type is checked with. */
const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken])
/** A signature's parameters as its calls pass arguments: without a `this` parameter. */
const parametersOf = (declaration: ts.SignatureDeclaration | ts.JSDocSignature) =>
  (declaration.parameters as readonly (ts.ParameterDeclaration | ts.JSDocParameterTag)[]).filter(each => !(ts.isIdentifier(each.name) && each.name.text === 'this'))
/** A value position whose contextual type is a face the value is handed to. */
function handedOver(node: ts.Node): node is ts.Expression {
  const parent = node.parent
  if (parent === undefined) return false
  if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) return parent.arguments?.includes(node as ts.Expression) === true
  if (ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertyAssignment(parent)) return parent.initializer === node
  if (ts.isShorthandPropertyAssignment(parent)) return parent.name === node
  if (ts.isBinaryExpression(parent)) {
    // A destructuring assignment's pattern is no face: its reads are reported as destructuring.
    return ASSIGNMENTS.has(parent.operatorToken.kind) && parent.right === node && !ts.isObjectLiteralExpression(parent.left) && !ts.isArrayLiteralExpression(parent.left)
  }
  if (ts.isArrowFunction(parent)) return parent.body === node
  if (ts.isSatisfiesExpression(parent)) return parent.expression === node
  return ts.isReturnStatement(parent) || ts.isArrayLiteralExpression(parent) || ts.isJsxExpression(parent)
}
const brief = (node: ts.Node) => {
  const text = node.getText().replace(/\s+/g, ' ')
  return text.length > 80 ? `${text.slice(0, 79)}…` : text
}
const position = (node: ts.Node) => {
  const file = node.getSourceFile()
  return `${repoPath(file.fileName)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
}
/** The file and line a `file:line what` entry starts with. */
function located(entry: string): { file: string; line: number } {
  const match = /^([^:]*):(\d+) /.exec(entry)
  return match === null ? { file: entry, line: 0 } : { file: match[1]!, line: Number(match[2]) }
}
/** Orders `file:line what` entries by file, then by line as a number, then by text. */
export function byPosition(a: string, b: string): number {
  const [x, y] = [located(a), located(b)]
  const text = a < b ? -1 : a > b ? 1 : 0
  return x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line || text
}

/** An expression a value passed through, and the type it had there. */
interface Origin { node: ts.Node; type: ts.Type }
/** Where an origin outside the reported code comes from. */
const from = (origin: Origin, site: ts.Node) => origin.node.getSourceFile() === site.getSourceFile()
  && origin.node.pos >= site.pos && origin.node.end <= site.end ? '' : ` (${brief(origin.node)} at ${position(origin.node)})`

/** Source edits and added files a check runs on instead of the tree on disk. */
export interface Variant { edit?: Record<string, (text: string) => string>; add?: Record<string, string> }
/** Where src/ may keep listening to a deprecated event: the one file, and how many listeners it has there. */
export interface EventAllowance { file: string; listeners: number }
/** What the scans of each tsconfig collect. */
interface Collected {
  found: Set<string>
  allowed: Set<string>
  listens: Set<string>
  /** The listeners on an allowed deprecated event in its allowed file, and what the host's tags on that event say. */
  kept: Map<string, { entries: Map<number, string>; notes: Set<string> }>
  /** What the host's @deprecated tags say, by the name of each member reported. */
  tags: Map<string, Set<string>>
  diagnostics: Set<string>
}

/** A tsconfig's program, through the language service, which also gives TypeScript's suggestion diagnostics. */
function load(config: string, variant: Variant): ts.LanguageService {
  const parsed = ts.getParsedCommandLineOfConfigFile(resolve(ROOT, config), {}, {
    ...ts.sys, onUnRecoverableConfigFileDiagnostic: diagnostic => { throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')) },
  })
  if (parsed === undefined) throw new Error(`cannot read ${config}`)
  const texts = new Map<string, string>([
    ...Object.entries(variant.edit ?? {}).map(([path, edit]) => [resolve(ROOT, path), edit(readFileSync(resolve(ROOT, path), 'utf8'))] as const),
    ...Object.entries(variant.add ?? {}).map(([path, text]) => [resolve(ROOT, path), text] as const),
  ])
  // Every installed host package, also one src/ imports nowhere: a service src/ reads through `ctx.get(name)`
  // or a face, or a session event type, may be declared only there.
  const scope = resolve(ROOT, 'node_modules/@deepseek-ai')
  const hostTypes = resolve(ROOT, 'tests/.installed-host-types.d.ts')
  texts.set(hostTypes, readdirSync(scope).filter(name => ts.sys.fileExists(resolve(scope, name, 'package.json')))
    .map(name => `import type {} from '@deepseek-ai/${name}'`).join('\n'))
  const added = Object.keys(variant.add ?? {}).map(path => resolve(ROOT, path))
  // The directories added files are in, so that a package added under node_modules resolves through its package.json.
  const directories = new Set<string>()
  for (const path of added) for (let dir = dirname(path); !directories.has(dir) && dir !== dirname(dir); dir = dirname(dir)) directories.add(dir)
  const names = [...parsed.fileNames, ...added, hostTypes]
  const readFile = (path: string) => texts.get(resolve(path)) ?? ts.sys.readFile(path)
  return ts.createLanguageService({
    getCompilationSettings: () => parsed.options,
    getScriptFileNames: () => names,
    getScriptVersion: () => '0',
    getScriptSnapshot: path => {
      const text = readFile(path)
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text)
    },
    getCurrentDirectory: () => ROOT,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getDefaultLibFileName: options => ts.getDefaultLibFilePath(options),
    readFile,
    fileExists: path => texts.has(resolve(path)) || ts.sys.fileExists(path),
    directoryExists: path => directories.has(resolve(path)) || ts.sys.directoryExists(path),
    getDirectories: ts.sys.getDirectories,
    realpath: ts.sys.realpath,
  })
}

/** One tsconfig's program, scanned for dependencies on deprecated host members. */
class Scan {
  private readonly program: ts.Program
  private readonly checker: ts.TypeChecker
  private readonly files: ts.SourceFile[]
  private readonly context: ts.Type
  private readonly events: ts.Type
  /** Whether any host declaration this program loads carries @deprecated; without one nothing can be reported. */
  private anyRetired = false
  /** Member names some host declaration marks @deprecated: a cheap filter before the type checks. */
  private readonly retiredNames = new Set<string>()
  /** Where each host @deprecated tag is, the member it marks (the member TypeScript's own report names) and what it says. */
  private readonly retiredTags: { file: string; pos: number; end: number; name: string; note: string }[] = []
  /** The session event types that the host's `SessionEventMap` declares @deprecated, by type. */
  private readonly retiredEvents = new Map<string, ts.Symbol>()
  /** Each expression's origins, kept once a query that reached it has settled. */
  private readonly traced = new Map<ts.Node, Origin[]>()
  /** The query being settled: origins so far, what this pass computed or is computing, and what a cycle read back early. */
  private pass: { tentative: Map<ts.Node, Origin[]>; done: Set<ts.Node>; active: Set<ts.Node>; early: [ts.Node, number][] } | undefined
  private calls: Map<ts.Node, ts.NodeArray<ts.Expression>[]> | undefined
  private assignments: Map<ts.Node, ts.Expression[]> | undefined

  constructor(private readonly languageService: ts.LanguageService, config: string) {
    const program = languageService.getProgram()
    if (program === undefined) throw new Error(`${config}: no program`)
    this.program = program
    this.checker = program.getTypeChecker()
    this.files = program.getSourceFiles().filter(file => !file.isDeclarationFile && repoPath(file.fileName).startsWith('src/'))
    // The host's Context and Events, merged with every augmentation this program loads, and each
    // SessionEventMap a file with a @deprecated tag declares or augments.
    const merged: Partial<Record<'Context' | 'Events', ts.Type>> = {}
    const sessionEvents = new Set<ts.Symbol>()
    for (const file of program.getSourceFiles()) {
      if (!hostFile(file.fileName)) continue
      const cordis = file.fileName.includes('/node_modules/@deepseek-ai/cordis/')
      if (!cordis && !file.text.includes('@deprecated')) continue
      visit(file, node => {
        if (cordis && ts.isInterfaceDeclaration(node) && (node.name.text === 'Context' || node.name.text === 'Events')) {
          const symbol = this.checker.getSymbolAtLocation(node.name)
          if (symbol !== undefined) merged[node.name.text] ??= this.checker.getDeclaredTypeOfSymbol(symbol)
        }
        if (ts.isInterfaceDeclaration(node) && node.name.text === 'SessionEventMap') {
          const symbol = this.checker.getSymbolAtLocation(node.name)
          if (symbol !== undefined) sessionEvents.add(symbol)
        }
        const tags = deprecationTags(node)
        if (tags.length === 0) return
        this.anyRetired = true
        const name = ts.getNameOfDeclaration(node as ts.Declaration)
        if (name === undefined || !(ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))) return
        this.retiredNames.add(name.text)
        for (const tag of tags) this.retiredTags.push({ file: file.fileName, pos: tag.pos, end: tag.end, name: name.text, note: tagNote(file.fileName, tag) })
      })
    }
    if (merged.Context === undefined || merged.Events === undefined) throw new Error(`${config}: the host's Context and Events declarations are not loaded`)
    this.context = merged.Context
    this.events = merged.Events
    for (const symbol of sessionEvents) {
      for (const type of this.checker.getPropertiesOfType(this.checker.getDeclaredTypeOfSymbol(symbol))) {
        if (deprecatedMember(type)) this.retiredEvents.set(type.name, type)
      }
    }
  }

  private symbolOf(node: ts.Node): ts.Symbol | undefined {
    const symbol = this.checker.getSymbolAtLocation(node)
    return symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol
  }

  private constituents(type: ts.Type): ts.Type[] {
    const base = this.checker.getNonNullableType(type)
    return (base.isUnion() ? base.types : [base]).map(each => this.checker.getApparentType(each))
  }

  /** A signature's declaration, and for an overload signature the implementation with a body that its calls run. */
  private implementations(declaration: ts.SignatureDeclaration | ts.JSDocSignature): ts.Node[] {
    const overloadable = (node: ts.Node): node is ts.FunctionDeclaration | ts.MethodDeclaration | ts.ConstructorDeclaration =>
      ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)
    if (!overloadable(declaration) || declaration.body !== undefined) return [declaration]
    const siblings = ts.isConstructorDeclaration(declaration) ? declaration.parent.members
      : declaration.name === undefined ? [] : this.checker.getSymbolAtLocation(declaration.name)?.declarations ?? []
    return [declaration, ...siblings.filter(each => overloadable(each) && each.kind === declaration.kind && each.body !== undefined)]
  }

  /** What src/ passes for a parameter: its default, and the arguments at the calls TypeScript resolves to its function. */
  private argumentsFor(parameter: ts.ParameterDeclaration): ts.Expression[] {
    const values = parameter.initializer === undefined ? [] : [parameter.initializer]
    if (parameter.dotDotDotToken !== undefined) return values
    if (this.calls === undefined) {
      const calls = new Map<ts.Node, ts.NodeArray<ts.Expression>[]>()
      this.calls = calls
      for (const file of this.files) {
        visit(file, node => {
          if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return
          const declaration = this.checker.getResolvedSignature(node)?.declaration
          if (declaration === undefined || node.arguments === undefined || !inSource(declaration)) return
          // A call TypeScript resolves to an overload signature runs the implementation.
          for (const target of this.implementations(declaration)) calls.set(target, [...calls.get(target) ?? [], node.arguments])
        })
      }
    }
    const index = parametersOf(parameter.parent).indexOf(parameter)
    return [...values, ...(this.calls.get(parameter.parent) ?? []).flatMap(args => args[index] ?? [])]
  }

  /** The values src/ assigns to a declaration after it: `name = value`, `this.name ??= value` and the like. */
  private assignedTo(declaration: ts.Node): ts.Expression[] {
    if (this.assignments === undefined) {
      const assignments = new Map<ts.Node, ts.Expression[]>()
      this.assignments = assignments
      for (const file of this.files) {
        visit(file, node => {
          if (!ts.isBinaryExpression(node) || !ASSIGNMENTS.has(node.operatorToken.kind)) return
          let target: ts.Expression = node.left
          while (wrapper(target)) target = target.expression
          const name = ts.isIdentifier(target) ? target : ts.isPropertyAccessExpression(target) ? target.name : undefined
          for (const each of (name === undefined ? undefined : this.symbolOf(name))?.declarations ?? []) {
            if (inSource(each)) assignments.set(each, [...assignments.get(each) ?? [], node.right])
          }
        })
      }
    }
    return this.assignments.get(declaration) ?? []
  }

  /** The string literals an expression can be: its literal type, or the literals that reach it the ways a host value does. */
  private stringValues(node: ts.Expression, seen = new Set<ts.Node>()): string[] {
    if (seen.has(node)) return []
    seen.add(node)
    const type = this.checker.getTypeAtLocation(node)
    const parts = type.isUnion() ? type.types : [type]
    if (parts.every(part => part.isStringLiteral())) return parts.map(part => (part as ts.StringLiteralType).value)
    if (wrapper(node) || ts.isSpreadElement(node)) return this.stringValues(node.expression, seen)
    if (ts.isConditionalExpression(node)) return [...this.stringValues(node.whenTrue, seen), ...this.stringValues(node.whenFalse, seen)]
    // A list of alternatives in REQUIREMENTS; elsewhere TypeScript lets no array stand for a name.
    if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(element => this.stringValues(element, seen))
    if (ts.isBinaryExpression(node)) {
      const kind = node.operatorToken.kind
      return [...LEFT_RESULT.has(kind) ? this.stringValues(node.left, seen) : [], ...RIGHT_RESULT.has(kind) ? this.stringValues(node.right, seen) : []]
    }
    // A variable, a parameter, or a property of an object or class declared in src/ (`NAMES.event`, `NAMES['event']`).
    const name = ts.isIdentifier(node) ? node : ts.isPropertyAccessExpression(node) ? node.name
      : ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression : undefined
    return name === undefined ? [] : this.symbolValues(this.symbolOf(name), seen)
  }

  /** The string literals src/ gives a symbol: its initializer, default or arguments, each assignment, and the member it destructures. */
  private symbolValues(symbol: ts.Symbol | undefined, seen: Set<ts.Node>): string[] {
    return (symbol?.declarations ?? []).filter(inSource).flatMap(declaration => {
      if (seen.has(declaration)) return []
      seen.add(declaration)
      const assigned = this.assignedTo(declaration).flatMap(value => this.stringValues(value, seen))
      if ((ts.isVariableDeclaration(declaration) || ts.isPropertyDeclaration(declaration) || ts.isPropertyAssignment(declaration)) && declaration.initializer !== undefined) {
        return [...this.stringValues(declaration.initializer, seen), ...assigned]
      }
      if (ts.isShorthandPropertyAssignment(declaration)) return [...this.symbolValues(this.checker.getShorthandAssignmentValueSymbol(declaration), seen), ...assigned]
      if (ts.isParameter(declaration)) return [...this.argumentsFor(declaration).flatMap(argument => this.stringValues(argument, seen)), ...assigned]
      if (ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent) && declaration.dotDotDotToken === undefined) {
        const keys = this.keys(declaration)
        const members = this.destructured(declaration.parent).flatMap(source => this.constituents(source.type))
          .flatMap(type => keys.map(key => this.checker.getPropertyOfType(type, key)))
        const defaults = declaration.initializer === undefined ? [] : this.stringValues(declaration.initializer, seen)
        return [...members.flatMap(member => this.symbolValues(member, seen)), ...defaults, ...assigned]
      }
      return assigned
    })
  }

  /** The value an expression has, with the types it had before casts, aliases and faces hid them. */
  private origins(node: ts.Expression): Origin[] {
    const known = this.traced.get(node)
    if (known !== undefined) return known
    if (this.pass !== undefined) return this.step(node, this.pass)
    // A cycle (`x = y ?? …; y = x`) leaves what an expression on it read from the others incomplete in one
    // pass: passes repeat, each from what the last found, until none adds an origin. Only then is it kept.
    const tentative = new Map<ts.Node, Origin[]>()
    let found: Origin[]
    let stale: boolean
    try {
      do {
        const pass: NonNullable<Scan['pass']> = { tentative, done: new Set(), active: new Set(), early: [] }
        this.pass = pass
        found = this.step(node, pass)
        // Another pass only when a cycle read an expression before it had all it found in this one.
        stale = pass.early.some(([each, length]) => (tentative.get(each)?.length ?? 0) > length)
      } while (stale)
    } finally {
      this.pass = undefined
    }
    for (const [each, origins] of tentative) this.traced.set(each, origins)
    return found
  }

  /** One expression's origins in a pass: from what this pass computed, or, on a cycle, from what the last pass found. */
  private step(node: ts.Expression, pass: NonNullable<Scan['pass']>): Origin[] {
    if (pass.done.has(node)) return pass.tentative.get(node) ?? []
    if (pass.active.has(node)) {
      const early = pass.tentative.get(node) ?? []
      pass.early.push([node, early.length])
      return early
    }
    pass.active.add(node)
    const found: Origin[] = [{ node, type: this.checker.getTypeAtLocation(node) }]
    const add = (...lists: Origin[][]) => { for (const list of lists) for (const origin of list) found.push(origin) }
    if (wrapper(node)) add(this.origins(node.expression))
    else if (ts.isConditionalExpression(node)) add(this.origins(node.whenTrue), this.origins(node.whenFalse))
    else if (ts.isBinaryExpression(node)) {
      if (LEFT_RESULT.has(node.operatorToken.kind)) add(this.origins(node.left))
      if (RIGHT_RESULT.has(node.operatorToken.kind)) add(this.origins(node.right))
    } else if (ts.isIdentifier(node)) add(this.declared(this.symbolOf(node)))
    else if (ts.isPropertyAccessExpression(node)) {
      const sources = this.origins(node.expression)
      add(this.members(node, sources, [node.name.text]), this.own(sources, [node.name.text]), this.declared(this.symbolOf(node.name)))
    } else if (ts.isElementAccessExpression(node)) {
      const sources = this.origins(node.expression)
      const names = this.stringValues(node.argumentExpression)
      add(this.members(node, sources, names), this.own(sources, names))
    } else if (ts.isCallExpression(node)) add(this.service(node))
    pass.active.delete(node)
    pass.done.add(node)
    // Each origin once, in the order first found: shared paths would otherwise multiply the list.
    const seen = new Map<ts.Node, Set<ts.Type>>()
    const deduped: Origin[] = []
    for (const origin of found) {
      const types = seen.get(origin.node) ?? new Set<ts.Type>()
      if (types.has(origin.type)) continue
      types.add(origin.type); seen.set(origin.node, types); deduped.push(origin)
    }
    pass.tentative.set(node, deduped)
    return deduped
  }

  /** What src/ gives a symbol: where it is declared, and in every assignment to it. */
  private declared(symbol: ts.Symbol | undefined): Origin[] {
    return (symbol?.declarations ?? []).filter(inSource).flatMap(declaration => {
      const assigned = this.assignedTo(declaration).flatMap(value => this.origins(value))
      if ((ts.isVariableDeclaration(declaration) || ts.isPropertyDeclaration(declaration) || ts.isPropertyAssignment(declaration)) && declaration.initializer !== undefined) {
        return [...this.origins(declaration.initializer), ...assigned]
      }
      if (ts.isShorthandPropertyAssignment(declaration)) return [...this.declared(this.checker.getShorthandAssignmentValueSymbol(declaration)), ...assigned]
      if (ts.isBindingElement(declaration)) return [...this.bound(declaration), ...assigned]
      if (ts.isParameter(declaration)) return [...this.argumentsFor(declaration).flatMap(argument => this.origins(argument)), ...assigned]
      return assigned
    })
  }

  /**
   * The member of its pattern's value that a destructured name takes, and its default; an object rest
   * element keeps the value's other members.
   */
  private bound(element: ts.BindingElement): Origin[] {
    if (!ts.isObjectBindingPattern(element.parent)) return []
    if (element.dotDotDotToken !== undefined) return this.destructured(element.parent)
    const sources = this.destructured(element.parent)
    const keys = this.keys(element)
    return [...this.members(element, sources, keys), ...this.own(sources, keys), ...element.initializer === undefined ? [] : this.origins(element.initializer)]
  }

  /** What src/ gives the members of these values' types that src/ declares: `deps.registry` where `deps` got `{ registry: value }`. */
  private own(sources: Origin[], names: readonly string[]): Origin[] {
    const members = new Set(sources.flatMap(source => this.constituents(source.type)).flatMap(type => names.map(name => this.checker.getPropertyOfType(type, name))))
    return [...members].flatMap(member => this.declared(member))
  }

  /** The value a binding pattern destructures. */
  private destructured(pattern: ts.ObjectBindingPattern): Origin[] {
    const owner = pattern.parent
    const own: Origin = { node: pattern, type: this.checker.getTypeAtLocation(pattern) }
    if (ts.isVariableDeclaration(owner) && owner.initializer !== undefined) return [own, ...this.origins(owner.initializer)]
    if (ts.isParameter(owner)) return [own, ...this.argumentsFor(owner).flatMap(argument => this.origins(argument))]
    if (ts.isBindingElement(owner)) return [own, ...this.bound(owner)]
    return [own]
  }

  /** The member names a binding element reads. */
  private keys(element: ts.BindingElement): string[] {
    const key = element.propertyName ?? element.name
    if (ts.isIdentifier(key) || ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) return [key.text]
    return ts.isComputedPropertyName(key) ? this.stringValues(key.expression) : []
  }

  /** The host's types for members read from values of these origins. */
  private members(node: ts.Node, sources: Origin[], names: readonly string[]): Origin[] {
    return sources.flatMap(source => this.constituents(source.type)).flatMap(type => names.flatMap(name => {
      const member = this.checker.getPropertyOfType(type, name)
      return member !== undefined && (member.declarations ?? []).some(fromHost) ? [{ node, type: this.checker.getTypeOfSymbol(member) }] : []
    }))
  }

  /** `ctx.get(name)`: the service the host's Context declares under each name the argument can be. */
  private service(call: ts.CallExpression): Origin[] {
    const [name] = call.arguments
    const callee = call.expression
    const methods = ts.isPropertyAccessExpression(callee) ? [callee.name.text]
      : ts.isElementAccessExpression(callee) ? this.stringValues(callee.argumentExpression) : []
    if (name === undefined || !methods.includes('get')) return []
    const declaration = this.checker.getResolvedSignature(call)?.declaration
    if (declaration === undefined || !declaration.getSourceFile().fileName.includes('/node_modules/@deepseek-ai/cordis/')) return []
    return this.members(call, [{ node: call, type: this.context }], this.stringValues(name))
  }

  /** The first origin whose type has `name` as a deprecated host member, and that member. */
  private retired(sources: Origin[], name: string): { origin: Origin; member: ts.Symbol } | undefined {
    for (const origin of sources) {
      for (const type of this.constituents(origin.type)) {
        const member = this.checker.getPropertyOfType(type, name)
        if (deprecatedMember(member)) return { origin, member }
      }
    }
    return undefined
  }

  /** Members a face declared in src/ names that the host deprecates on a value handed to it. */
  private hidden(face: ts.Type, sources: () => Origin[]): { name: string; origin: Origin; member: ts.Symbol }[] {
    const types = this.constituents(face)
    const names = [...this.retiredNames].filter(name => types.some(type => (this.checker.getPropertyOfType(type, name)?.declarations ?? []).some(inSource)))
    if (names.length === 0) return []
    const list = sources()
    return names.flatMap(name => {
      const retired = this.retired(list, name)
      return retired === undefined ? [] : [{ name, ...retired }]
    })
  }

  /**
   * The deprecated host member a seam names: an event, the session event type after `session/event`
   * (`session/event compaction/start data.compactionId`), or a member on a path from the host's Context
   * such as `service.method`.
   */
  private retiredSeam(seam: string): ts.Symbol | undefined {
    const [head = '', second] = seam.split(' ')
    if (head.includes('/')) {
      const event = this.checker.getPropertyOfType(this.events, head)
      if (deprecatedMember(event)) return event
      return head === 'session/event' && second !== undefined ? this.retiredEvents.get(second) : undefined
    }
    let type: ts.Type = this.context
    for (const segment of head.split('.')) {
      const member = this.checker.getPropertyOfType(this.checker.getNonNullableType(type), segment)
      if (member === undefined) return undefined
      if (deprecatedMember(member)) return member
      type = this.checker.getTypeOfSymbol(member)
    }
    return undefined
  }

  /**
   * The deprecated session event types a comparison can hold for: a type both sides can be, or, where one
   * side has no string literal (`any`, a `string`), a type the other side names, unless that side's own type
   * is a union of string literals, a discriminant such as `event.type`.
   */
  private comparedEvents(left: ts.Expression, right: ts.Expression): string[] {
    const sides = [left, right].map(side => ({ side, values: this.stringValues(side) }))
    const both = sides.every(({ values }) => values.length > 0)
    const types = both ? sides[0]!.values.filter(type => sides[1]!.values.includes(type)) : sides.flatMap(({ side, values }) => {
      const type = this.checker.getNonNullableType(this.checker.getTypeAtLocation(side))
      return type.isUnion() && type.types.every(each => each.isStringLiteral()) ? [] : values
    })
    return [...new Set(types)].filter(type => this.retiredEvents.has(type))
  }

  run(allowances: Readonly<Record<string, EventAllowance>>, collected: Collected): void {
    const checker = this.checker
    const { found, allowed, listens, kept, tags } = collected
    for (const file of this.files) {
      const path = repoPath(file.fileName)
      // An entry, and what the host's tags on the member it depends on say, under that member's name.
      const report = (node: ts.Node, what: string, name: string, declarations: readonly ts.Node[] | undefined) => {
        found.add(`${position(node)} ${what}`)
        collect(tags, name, notesOf(declarations))
      }
      // An entry of REQUIREMENTS in src/host-seams.ts, or the value of a `*_SEAM` constant.
      const seamValue = (node: ts.Node): node is ts.Expression => ts.isExpression(node) && (
        (ts.isVariableDeclaration(node.parent) && node.parent.initializer === node && /_SEAM$/.test(node.parent.name.getText()))
        || (path === 'src/host-seams.ts' && ts.isArrayLiteralExpression(node.parent) && !ts.isArrayLiteralExpression(node)
          && ts.findAncestor(node, ancestor => ts.isVariableDeclaration(ancestor) && ancestor.name.getText() === 'REQUIREMENTS') !== undefined))
      const seams = (node: ts.Expression) => {
        for (const seam of this.stringValues(node)) {
          const member = this.retiredSeam(seam)
          if (member !== undefined) report(node, `seam '${seam}'`, member.name, member.declarations)
        }
      }
      visit(file, node => {
        // A listener on a deprecated event, whose name may reach the call as a literal type or a constant.
        if (ts.isCallExpression(node)) {
          const callee = node.expression
          const methods = ts.isPropertyAccessExpression(callee) ? [callee.name.text]
            : ts.isElementAccessExpression(callee) ? this.stringValues(callee.argumentExpression) : []
          const [name] = node.arguments
          if (methods.some(method => method === 'on' || method === 'once') && name !== undefined) {
            for (const event of this.stringValues(name)) {
              listens.add(`${path} ${event}`)
              const symbol = checker.getPropertyOfType(this.events, event)
              if (!deprecatedMember(symbol)) continue
              if (allowances[event]?.file !== path) { report(node, `listens to ${event}`, event, symbol.declarations); continue }
              allowed.add(event)
              const listeners = kept.get(event) ?? { entries: new Map<number, string>(), notes: new Set<string>() }
              listeners.entries.set(node.getStart(), `${position(node)} listens to ${event}`)
              for (const note of notesOf(symbol.declarations)) listeners.notes.add(note)
              kept.set(event, listeners)
            }
          }
        }
        if (!this.anyRetired) return
        if (ts.isIdentifier(node)) {
          const symbol = this.symbolOf(node)
          if (deprecatedMember(symbol)) report(node, `reads ${node.text}`, symbol.name, symbol.declarations)
        }
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
          const declaration = checker.getResolvedSignature(node)?.declaration
          if (declaration !== undefined && fromHost(declaration) && markedDeprecated(declaration)) {
            const name = ts.getNameOfDeclaration(declaration as ts.Declaration)
            const member = name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) ? name.text : brief(node.expression)
            report(node, `calls ${node.expression.getText()}`, member, [declaration])
          }
          // A seam handed to a function declared in src/, such as HostSeams.observe.
          if (declaration !== undefined && inSource(declaration)) {
            parametersOf(declaration).forEach((parameter, index) => {
              const argument = node.arguments?.[index]
              if (argument !== undefined && ts.isIdentifier(parameter.name) && parameter.name.text === 'seam') seams(argument)
            })
          }
        }
        if (seamValue(node)) seams(node)
        // A deprecated session event type compared with `===`, `!==`, `==`, `!=` or in a `case`, as in `event.type === 'x'`.
        if (this.retiredEvents.size > 0) {
          const sides = ts.isBinaryExpression(node) && EQUALITY.has(node.operatorToken.kind) ? [node.left, node.right]
            : ts.isCaseClause(node) ? [node.parent.parent.expression, node.expression] : undefined
          for (const type of sides === undefined ? [] : this.comparedEvents(sides[0]!, sides[1]!)) {
            report(node, `compares with session event ${type}`, type, this.retiredEvents.get(type)?.declarations)
          }
        }
        // `service as unknown as Face`: a face over a host value must not name a member the host retires,
        // also when a later cast (`as Face as any`) hides it again.
        if (cast(node)) {
          let source: ts.Expression = node.expression
          while (wrapper(source)) source = source.expression
          for (const { name, origin, member } of this.hidden(checker.getTypeFromTypeNode(node.type), () => this.origins(node.expression))) {
            report(node, `casts ${brief(source)} to a face naming ${name}${from(origin, node)}`, member.name, member.declarations)
          }
        }
        // The same face where a host value is passed, assigned or returned without a cast.
        if (handedOver(node)) {
          const face = checker.getContextualType(node)
          for (const { name, origin, member } of face === undefined ? [] : this.hidden(face, () => this.origins(node))) {
            report(node, `passes ${brief(node)} as a face naming ${name}${from(origin, node)}`, member.name, member.declarations)
          }
        }
        // A read through a face or an `any` that a host value reaches. A read the host's own type
        // declares is reported above as a read of the member itself.
        if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
          const names = ts.isPropertyAccessExpression(node) ? [node.name.text] : this.stringValues(node.argumentExpression)
          for (const name of names) {
            if (!this.retiredNames.has(name) || (ts.isPropertyAccessExpression(node) && deprecatedMember(this.symbolOf(node.name)))) continue
            const retired = this.retired(this.origins(node.expression), name)
            if (retired !== undefined) report(node, `reads ${name} of ${brief(node.expression)}${from(retired.origin, node)}`, retired.member.name, retired.member.declarations)
          }
        }
        if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && node.dotDotDotToken === undefined) {
          const owner = node.parent.parent
          for (const name of this.keys(node).filter(name => this.retiredNames.has(name))) {
            const retired = this.retired(this.destructured(node.parent), name)
            const source = ts.isVariableDeclaration(owner) && owner.initializer !== undefined ? ` from ${brief(owner.initializer)}` : ''
            if (retired !== undefined) report(node, `destructures ${name}${source}${from(retired.origin, owner)}`, retired.member.name, retired.member.declarations)
          }
        }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isObjectLiteralExpression(node.left)) {
          const assignment = node
          // A nested pattern (`({ a: { b } } = value)`, also `({ a: { b } = fallback } = value)`) destructures the
          // member its key names; a fallback is itself such an assignment (`{ b } = fallback`), visited on its own.
          const destructure = (pattern: ts.ObjectLiteralExpression, sources: () => Origin[]): void => {
            for (const property of pattern.properties) {
              const key = ts.isShorthandPropertyAssignment(property) || ts.isPropertyAssignment(property) ? property.name : undefined
              const names = key === undefined ? [] : ts.isComputedPropertyName(key) ? this.stringValues(key.expression)
                : ts.isIdentifier(key) || ts.isStringLiteralLike(key) || ts.isNumericLiteral(key) ? [key.text] : []
              for (const name of names.filter(name => this.retiredNames.has(name))) {
                const retired = this.retired(sources(), name)
                if (retired !== undefined) report(property, `destructures ${name} from ${brief(assignment.right)}${from(retired.origin, assignment)}`, retired.member.name, retired.member.declarations)
              }
              if (!ts.isPropertyAssignment(property)) continue
              const value = property.initializer
              const target = ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken ? value.left : value
              if (ts.isObjectLiteralExpression(target)) {
                destructure(target, () => { const outer = sources(); return [...this.members(target, outer, names), ...this.own(outer, names)] })
              }
            }
          }
          destructure(node.left, () => this.origins(assignment.right))
        }
      })
      // TypeScript's own deprecation reports against a host declaration.
      for (const diagnostic of this.anyRetired ? this.languageService.getSuggestionDiagnostics(file.fileName) : []) {
        if (diagnostic.code !== 6385 && diagnostic.code !== 6387) continue
        if (!diagnostic.relatedInformation?.some(info => info.file !== undefined && hostFile(info.file.fileName))) continue
        const tag = diagnostic.relatedInformation.flatMap(info => this.retiredTags.filter(each => each.file === info.file?.fileName
          && info.start !== undefined && each.pos <= info.start && info.start < each.end))[0]
        const member = tag?.name ?? file.text.slice(diagnostic.start, diagnostic.start + diagnostic.length).replace(/^['"`]|['"`]$/g, '')
        found.add(`${path}:${file.getLineAndCharacterOfPosition(diagnostic.start).line + 1} ${member} is deprecated (TypeScript ${diagnostic.code})`)
        if (tag !== undefined) collect(tags, member, [tag.note])
      }
    }
  }

  /** Each syntactic and semantic diagnostic TypeScript gives these files, where this program has them. */
  diagnose(paths: readonly string[], diagnostics: Set<string>): void {
    for (const path of paths) {
      const file = this.program.getSourceFile(path)
      if (file === undefined) continue
      for (const diagnostic of [...this.languageService.getSyntacticDiagnostics(path), ...this.languageService.getSemanticDiagnostics(path)]) {
        const line = diagnostic.start === undefined ? 0 : file.getLineAndCharacterOfPosition(diagnostic.start).line + 1
        diagnostics.add(`${repoPath(path)}:${line} TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`)
      }
    }
  }
}

/**
 * Every dependency of src/ on a deprecated host member, as described above, and
 * what the host's @deprecated tags on each member reported say (`tags`, by the
 * member's name). A listener on an event in `allowances`, in the file allowed,
 * goes to `allowed` instead, unless that file has more such listeners than the
 * allowance counts: then each of them is reported. `listens` holds every
 * `file event` pair a listener names, and `diagnostics` what TypeScript reports
 * in the variant's added and edited files.
 */
export function deprecatedDependencies(allowances: Readonly<Record<string, EventAllowance>>, variant: Variant = {},
  configs = ['tsconfig.json', 'tsconfig.client.json']): {
  found: string[]; allowed: Set<string>; listens: Set<string>; tags: Map<string, Set<string>>; diagnostics: string[]
} {
  const collected: Collected = { found: new Set(), allowed: new Set(), listens: new Set(), kept: new Map(), tags: new Map(), diagnostics: new Set() }
  const changed = [...Object.keys(variant.edit ?? {}), ...Object.keys(variant.add ?? {})].map(path => resolve(ROOT, path))
  for (const config of configs) {
    const scan = new Scan(load(config, variant), config)
    scan.run(allowances, collected)
    scan.diagnose(changed, collected.diagnostics)
  }
  // The host keeps a deprecated event for the listeners already there, not for new ones.
  for (const [event, { entries, notes }] of collected.kept) {
    const listeners = allowances[event]?.listeners ?? 0
    if (entries.size <= listeners) continue
    for (const entry of entries.values()) collected.found.add(`${entry} (allowed: ${listeners} in this file)`)
    collect(collected.tags, event, [...notes])
  }
  const { found, allowed, listens, tags, diagnostics } = collected
  return { found: [...found].sort(byPosition), allowed, listens, tags, diagnostics: [...diagnostics].sort(byPosition) }
}
