// MPLT Lab 3 - 01 INTERPRETER: write evaluate() and run()      (35 min)
//
// You get the Lab 2 parser, extended with let (Lecture 6), and the type checker with T-Let (Lecture 4). Both work.
// Your job: the second operation on the same tree. check() answers "what type, for every run".
// evaluate() answers "what value, for this run". Then run() = parse, check, evaluate.
//
// Run it: Playground: press Run. Local: npm test (or npm run lab3).
// The tests at the bottom print one line per step. You are done when the last line is: DONE
//
//   Step 1  Literals, variables, arithmetic, comparison: E-Int, E-Str, E-Var, E-Add, E-Sub, E-Mul, E-Gt.
//           A wrong tag at run time is not a CheckError: it is Stuck (no rule applies). asInt and asBool
//           are given and throw Stuck. Never let the host language decide ("1" + 1 is "11" in JavaScript,
//           it is Stuck in MiniLang).
//   Step 2  if: E-IfTrue and E-IfFalse. Exactly one branch is evaluated; the other stays in the tree untouched.
//   Step 3  let: E-Let. The initializer runs in the outer E, the body in a fresh copy { ...env, [name]: v }.
//           E itself must not change.
//   Step 4  run(src): parse, then check, then evaluate. Each stage has its own error class, and a failure
//           stops the pipeline: evaluate never starts for a rejected program.
//
// Rules: do not edit anything below the INSTRUCTOR ZONE line. Do not use any, as, ! or @ts-ignore.

// =====================================================================================
// STUDENT ZONE
// =====================================================================================

// ---------- Grammar (EBNF). Lab 2, plus let ----------
//   expr    = "let" IDENT "=" expr "in" expr
//           | "if" expr "then" expr "else" expr
//           | compare ;
//   compare = sum [ ">" sum ] ;
//   sum     = term { ("+" | "-") term } ;
//   term    = primary { "*" primary } ;
//   primary = INT | STRING | IDENT | "(" expr ")" ;
//
// Pipeline:  source text --tokenize--> Token[] --parse--> Expr --check--> Type
//                                                               \--evaluate--> Value      (today)

// ---------- AST: the Lab 2 Expr type, plus let ----------
type Expr =
  | { kind: "int"; value: number }
  | { kind: "str"; value: string }
  | { kind: "var"; name: string }
  | { kind: "add"; left: Expr; right: Expr }
  | { kind: "sub"; left: Expr; right: Expr }
  | { kind: "mul"; left: Expr; right: Expr }
  | { kind: "gt"; left: Expr; right: Expr }
  | { kind: "if"; cond: Expr; then: Expr; else: Expr }
  | { kind: "let"; name: string; value: Expr; body: Expr };

// ---------- Lexer (Lab 2, plus "=" and the keywords let, in) ----------
type Token = { kind: string; text: string; pos: number };

const RULES: [string, RegExp][] = [
  ["ws", /\s+/y],
  ["int", /[0-9]+/y],
  ["ident", /[A-Za-z_]\w*/y],
  ["str", /"[^"]*"/y],
  ["+", /\+/y],
  ["-", /-/y],
  ["*", /\*/y],
  [">", />/y],
  ["=", /=/y],
  ["(", /\(/y],
  [")", /\)/y],
];
const KW = new Set(["if", "then", "else", "let", "in"]);

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let pos = 0;
  while (pos < src.length) {
    const t = matchAt(src, pos);
    if (t.kind !== "ws") out.push(t);
    pos += t.text.length;
  }
  out.push({ kind: "eof", text: "", pos });
  return out;
}

function matchAt(src: string, pos: number): Token {
  for (const [kind, re] of RULES) {
    re.lastIndex = pos;
    const m = re.exec(src);
    if (m === null) continue;
    const k = kind === "ident" && KW.has(m[0]) ? m[0] : kind;
    return { kind: k, text: m[0], pos };
  }
  throw new Error(`bad character '${src[pos]}' at ${pos}`);
}

// ---------- Parser (Lab 2 solution, plus let) ----------
class Parser {
  private i = 0;
  private tokens: Token[];
  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  peek(): Token {
    return this.tokens[this.i];
  }
  next(): Token {
    return this.tokens[this.i++];
  }

  expect(kind: string): Token {
    const t = this.next();
    if (t.kind !== kind) throw new Error(`expected ${kind} at ${t.pos}`);
    return t;
  }
}

function parse(src: string): Expr {
  const p = new Parser(tokenize(src));
  const e = parseExpr(p);
  p.expect("eof");
  return e;
}

function parseExpr(p: Parser): Expr {
  if (p.peek().kind === "let") {
    p.next();
    const name = p.expect("ident").text;
    p.expect("=");
    const value = parseExpr(p);
    p.expect("in");
    return { kind: "let", name, value, body: parseExpr(p) };
  }
  if (p.peek().kind !== "if") return parseCompare(p);
  p.next();
  const cond = parseExpr(p);
  p.expect("then");
  const thenE = parseExpr(p);
  p.expect("else");
  return { kind: "if", cond, then: thenE, else: parseExpr(p) };
}

function parseCompare(p: Parser): Expr {
  const left = parseSum(p);
  if (p.peek().kind !== ">") return left;
  p.next();
  return { kind: "gt", left, right: parseSum(p) };
}

function parseSum(p: Parser): Expr {
  let left = parseTerm(p);
  while (p.peek().kind === "+" || p.peek().kind === "-") {
    const op = p.next().kind;
    const right = parseTerm(p);
    left =
      op === "+" ? { kind: "add", left, right } : { kind: "sub", left, right };
  }
  return left;
}

function parseTerm(p: Parser): Expr {
  let left = parsePrimary(p);
  while (p.peek().kind === "*") {
    p.next();
    left = { kind: "mul", left, right: parsePrimary(p) };
  }
  return left;
}

function parsePrimary(p: Parser): Expr {
  const t = p.next();
  switch (t.kind) {
    case "int":
      return { kind: "int", value: Number(t.text) };
    case "str":
      return { kind: "str", value: t.text.slice(1, -1) };
    case "ident":
      return { kind: "var", name: t.text };
    case "(": {
      const e = parseExpr(p);
      p.expect(")");
      return e;
    }
    default:
      throw new Error(`unexpected ${t.kind} at ${t.pos}`);
  }
}

// ---------- Static semantics ----------
type Type = "int" | "string" | "bool";
type Env = { [variable: string]: Type | undefined };
class CheckError extends Error {}

function assertNever(x: never): never {
  throw new Error("no case for: " + JSON.stringify(x));
}

function check(e: Expr, env: Env): Type {
  switch (e.kind) {
    case "int":
      return "int";
    case "str":
      return "string";
    case "var": {
      const t = env[e.name];
      if (t === undefined) throw new CheckError(`unbound variable '${e.name}'`);
      return t;
    }
    case "add": {
      const l = check(e.left, env);
      const r = check(e.right, env);
      if (l === "int" && r === "int") return "int";
      if (l === "string" && r === "string") return "string";
      throw new CheckError(
        `'+' needs int + int or string + string, got ${l} + ${r}`,
      );
    }
    case "sub":
    case "mul": {
      const l = check(e.left, env);
      const r = check(e.right, env);
      if (l !== "int" || r !== "int")
        throw new CheckError(`'${e.kind}' needs int, int, got ${l}, ${r}`);
      return "int";
    }
    case "gt": {
      const l = check(e.left, env);
      const r = check(e.right, env);
      if (l !== "int" || r !== "int")
        throw new CheckError(`'>' needs int > int, got ${l} > ${r}`);
      return "bool";
    }
    case "if": {
      const c = check(e.cond, env);
      if (c !== "bool")
        throw new CheckError(`if condition must be bool, got ${c}`);
      const t1 = check(e.then, env);
      const t2 = check(e.else, env);
      if (t1 !== t2)
        throw new CheckError(
          `if branches differ: then is ${t1}, else is ${t2}`,
        );
      return t1;
    }
    case "let": {
      const t1 = check(e.value, env);
      return check(e.body, { ...env, [e.name]: t1 });
    }
    default:
      return assertNever(e);
  }
}

// ---------- Dynamic semantics ----------
type Value = number | string | boolean;
type VEnv = { [variable: string]: Value | undefined };
class Stuck extends Error {}

function tag(v: Value): Type {
  return typeof v === "number"
    ? "int"
    : typeof v === "string"
      ? "string"
      : "bool";
}

function asInt(v: Value): number {
  if (typeof v !== "number")
    throw new Stuck(`expected int, got ${tag(v)} ${JSON.stringify(v)}`);
  return v;
}

function asBool(v: Value): boolean {
  if (typeof v !== "boolean")
    throw new Stuck(`expected bool, got ${tag(v)} ${JSON.stringify(v)}`);
  return v;
}

function todo(step: string): never {
  throw new Error(`TODO ${step}`);
}

// ---------- Evaluation ----------
function evaluate(e: Expr, env: VEnv): Value {
  switch (e.kind) {
    case "int":
      return e.value;

    case "str":
      return e.value;

    case "var": {
      const v = env[e.name];
      if (v === undefined) throw new Stuck(`unbound variable '${e.name}'`);
      return v;
    }

    case "add": {
      const left = evaluate(e.left, env);
      const right = evaluate(e.right, env);

      if (typeof left === "number" && typeof right === "number") {
        return left + right;
      }

      if (typeof left === "string" && typeof right === "string") {
        return left + right;
      }

      throw new Stuck(
        `'+' needs two ints or two strings, got ${tag(left)} + ${tag(right)}`,
      );
    }

    case "sub":
      return asInt(evaluate(e.left, env)) - asInt(evaluate(e.right, env));

    case "mul":
      return asInt(evaluate(e.left, env)) * asInt(evaluate(e.right, env));

    case "gt":
      return asInt(evaluate(e.left, env)) > asInt(evaluate(e.right, env));

    case "if": {
      const condition = asBool(evaluate(e.cond, env));

      if (condition) {
        return evaluate(e.then, env);
      }

      return evaluate(e.else, env);
    }

    case "let": {
      const value = evaluate(e.value, env);
      const newEnv: VEnv = { ...env, [e.name]: value };
      return evaluate(e.body, newEnv);
    }

    default:
      return assertNever(e);
  }
}

// ---------- run ----------
function run(src: string): Value {
  const e = parse(src);
  check(e, {});
  return evaluate(e, {});
}

// ---------- Try it ----------
const tryIt =
  'let age = 20 in let name = "Ada" in if age > 18 then name else "minor"';
console.log("tree:  ", show(parse(tryIt)));
console.log(
  "type:  ",
  describe(() => check(parse(tryIt), {})),
);
console.log(
  "value: ",
  describe(() => evaluate(parse(tryIt), {})),
);
console.log("");

// =====================================================================================
// INSTRUCTOR ZONE: DO NOT EDIT BELOW THIS LINE.
// =====================================================================================

// show() prints a tree with full parentheses, for example ((1 + 2) > 3).
type ShowNode = {
  kind: string;
  value?: unknown;
  name?: unknown;
  left?: ShowNode;
  right?: ShowNode;
  cond?: ShowNode;
  then?: ShowNode;
  else?: ShowNode;
  body?: ShowNode;
};

function opSymbol(kind: string): string {
  switch (kind) {
    case "add":
      return "+";
    case "sub":
      return "-";
    case "mul":
      return "*";
    case "gt":
      return ">";
    default:
      return "?" + kind;
  }
}

function isNode(x: unknown): x is ShowNode {
  return typeof x === "object" && x !== null && "kind" in x;
}

function show(n: ShowNode): string {
  if (n.kind === "str") return JSON.stringify(n.value);
  if (n.kind === "int") return String(n.value);
  if (n.kind === "var") return String(n.name);
  if (
    n.kind === "if" &&
    n.cond !== undefined &&
    n.then !== undefined &&
    n.else !== undefined
  )
    return `(if ${show(n.cond)} then ${show(n.then)} else ${show(n.else)})`;
  if (n.kind === "let" && isNode(n.value) && n.body !== undefined)
    return `(let ${String(n.name)} = ${show(n.value)} in ${show(n.body)})`;
  if (n.left !== undefined && n.right !== undefined)
    return `(${show(n.left)} ${opSymbol(n.kind)} ${show(n.right)})`;
  return `<unknown node ${JSON.stringify(n)}>`;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function describe(f: () => Value): string {
  try {
    return JSON.stringify(f());
  } catch (err) {
    if (err instanceof CheckError) return "CheckError: " + err.message;
    if (err instanceof Stuck) return "Stuck: " + err.message;
    return "Error: " + messageOf(err);
  }
}

type Group = "STEP 1" | "STEP 2" | "STEP 3" | "STEP 4";
type Row =
  | { group: Group; src: string; value: Value }
  | { group: Group; src: string; stuck: true }
  | { group: Group; src: string; run: Value }
  | { group: Group; src: string; runFails: string };

const RHO: VEnv = { x: 10, age: 20, name: "Ada" };

const TESTS: Row[] = [
  { group: "STEP 1", src: "42", value: 42 },
  { group: "STEP 1", src: '"hi"', value: "hi" },
  { group: "STEP 1", src: "x", value: 10 },
  { group: "STEP 1", src: "x + 5", value: 15 },
  { group: "STEP 1", src: 'name + "!"', value: "Ada!" },
  { group: "STEP 1", src: "8 - 3 - 2", value: 3 },
  { group: "STEP 1", src: "1 + 2 * 3", value: 7 },
  { group: "STEP 1", src: "age > 18", value: true },
  { group: "STEP 1", src: "2 * 3 > 7", value: false },
  { group: "STEP 1", src: "y + 1", stuck: true },
  { group: "STEP 1", src: "name + 1", stuck: true },
  { group: "STEP 1", src: '"3" * 2', stuck: true },
  { group: "STEP 1", src: "name > 1", stuck: true },
  { group: "STEP 1", src: "1 - (2 > 1)", stuck: true },
  { group: "STEP 2", src: 'if age > 18 then name else "minor"', value: "Ada" },
  {
    group: "STEP 2",
    src: 'if age > 30 then name else "minor"',
    value: "minor",
  },
  { group: "STEP 2", src: 'if 2 > 1 then 1 else "a" * 2', value: 1 },
  { group: "STEP 2", src: 'if 1 > 2 then "a" * 2 else 0', value: 0 },
  { group: "STEP 2", src: 'if 1 > 2 then 1 else "a" * 2', stuck: true },
  { group: "STEP 2", src: "if 1 then 2 else 3", stuck: true },
  { group: "STEP 2", src: 'if age > 18 then 1 else "one"', value: 1 },
  { group: "STEP 3", src: "let y = 5 in y * 2", value: 10 },
  { group: "STEP 3", src: "let y = 5 in y + x", value: 15 },
  { group: "STEP 3", src: "let x = 1 in x", value: 1 },
  { group: "STEP 3", src: 'let x = 1 in let x = "s" in x + "!"', value: "s!" },
  { group: "STEP 3", src: "let x = x * 2 in x", value: 20 },
  { group: "STEP 3", src: "let x = 10 in (let x = x + 1 in x) + x", value: 21 },
  { group: "STEP 3", src: "(let k = 2 in k) + k", stuck: true },
  {
    group: "STEP 3",
    src: "let k = 2 in (let k = k + 1 in k) + (let k = k * 10 in k)",
    value: 23,
  },
  { group: "STEP 3", src: "let y = y in y", stuck: true },
  {
    group: "STEP 4",
    src: 'let age = 20 in let name = "Ada" in if age > 18 then name else "minor"',
    run: "Ada",
  },
  {
    group: "STEP 4",
    src: 'let age = 17 in let name = "Ada" in if age > 18 then name else "minor"',
    run: "minor",
  },
  { group: "STEP 4", src: "let x = 10 in (let x = x + 1 in x) + x", run: 21 },
  { group: "STEP 4", src: "if 1 >", runFails: "Error: unexpected eof at 6" },
  {
    group: "STEP 4",
    src: 'if 2 > 1 then 10 else "minor"',
    runFails: "CheckError: if branches differ",
  },
  {
    group: "STEP 4",
    src: '(if 2 > 1 then 10 else "minor") + 1',
    runFails: "CheckError: if branches differ",
  },
  {
    group: "STEP 4",
    src: "x + 1",
    runFails: "CheckError: unbound variable 'x'",
  },
  { group: "STEP 4", src: '1 + "a"', runFails: "CheckError: '+' needs" },
];

function isStuck(f: () => Value): { ok: boolean; got: string } {
  try {
    return { ok: false, got: "no error, value " + JSON.stringify(f()) };
  } catch (err) {
    if (err instanceof Stuck) return { ok: true, got: "Stuck: " + err.message };
    if (err instanceof CheckError)
      return { ok: false, got: "CheckError: " + err.message };
    return { ok: false, got: "Error: " + messageOf(err) };
  }
}

function runRow(row: Row): { ok: boolean; expected: string; got: string } {
  if ("value" in row) {
    const got = describe(() => evaluate(parse(row.src), RHO));
    return {
      ok: got === JSON.stringify(row.value),
      expected: JSON.stringify(row.value),
      got,
    };
  }
  if ("stuck" in row) {
    const r = isStuck(() => evaluate(parse(row.src), RHO));
    return { ok: r.ok, expected: "Stuck", got: r.got };
  }
  if ("run" in row) {
    const got = describe(() => run(row.src));
    return {
      ok: got === JSON.stringify(row.run),
      expected: JSON.stringify(row.run),
      got,
    };
  }
  const got = describe(() => run(row.src));
  return {
    ok: got.startsWith(row.runFails),
    expected: row.runFails + " ...",
    got,
  };
}

const groups: Group[] = ["STEP 1", "STEP 2", "STEP 3", "STEP 4"];
let missing = 0;
for (const g of groups) {
  const rows = TESTS.filter((r) => r.group === g);
  const failing = rows
    .map((r) => ({ row: r, res: runRow(r) }))
    .filter((x) => !x.res.ok);
  const passed = rows.length - failing.length;
  console.log(
    `${failing.length === 0 ? "PASS" : "FAIL"}  ${g.padEnd(8)} ${passed}/${rows.length}`,
  );
  missing += failing.length;
  for (const { row, res } of failing.slice(0, 3)) {
    const src = row.src.length > 44 ? row.src.slice(0, 41) + "..." : row.src;
    console.log(
      `      ${JSON.stringify(src).padEnd(46)} expected ${res.expected}`,
    );
    console.log(`      ${"".padEnd(46)} got      ${res.got}`);
  }
  if (failing.length > 3)
    console.log(`      ... and ${failing.length - 3} more`);
}
console.log("");
console.log(missing === 0 ? "DONE" : `not yet (${missing} test(s) to go)`);
