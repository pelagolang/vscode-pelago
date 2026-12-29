// Tokenizes Pelago source with the shipped grammar, the way VS Code does (vscode-textmate + Oniguruma).
// With no arguments it checks a few built-in lines; with paths it tokenizes those `.pel` files or folders.
// Fails when the grammar does not load, a line does not tokenize, or a rule in package.json names a scope the grammar never produces.
const fs = require("fs");
const path = require("path");
const vt = require("vscode-textmate");
const onig = require("vscode-oniguruma");

const root = path.join(__dirname, "..");
const wasm = fs.readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm")).buffer;
const onigLib = onig.loadWASM(wasm).then(() => ({
  createOnigScanner: (p) => new onig.OnigScanner(p),
  createOnigString: (s) => new onig.OnigString(s),
}));
const registry = new vt.Registry({
  onigLib,
  loadGrammar: async (scope) => {
    const file = scope.startsWith("source.pelago-") ? "pelago-manifest.tmLanguage.json" : scope === "source.pelago" ? "pelago.tmLanguage.json" : scope.slice("source.".length) + ".tmLanguage.json";
    return vt.parseRawGrammar(fs.readFileSync(path.join(root, "syntaxes", file), "utf8"), file);
  },
});

const sample = `// a comment
/// a doc comment
@inline
pub fn add(inout a: int, sink b: int) -> int {
    let s = "sum #a and #(a + b)\\n"
    var n = 0x1F + 1_000
    for i in lo..hi step 2 { n += i }
    print(s)
    a.bump!()
    return a + b ?? none
}
obj point { x: int }
impl point { fn len(self) -> int { return self.x } }
unsafe async fn go() { await work() }
`;

function files(p) {
  const st = fs.statSync(p);
  if (st.isFile()) return [p];
  return fs.readdirSync(p).flatMap((n) => (n === "target" || n === ".git" || n === "node_modules" ? [] : files(path.join(p, n)))).filter((f) => f.endsWith(".pel"));
}

// The `pelago.yaml` grammar: every construct of the sample must get its scope.
async function checkManifest() {
  const grammar = await registry.loadGrammar("source.pelago-manifest");
  if (!grammar) throw new Error("the manifest grammar did not load");
  const sample = [
    ["# a comment", "comment.line.number-sign"],
    ["format: 1", "support.type.property-name"],
    ["format: 1", "constant.numeric.integer"],
    ["fmt:", "support.type.property-name"],
    ["  indent: 4  # spaces", "comment.line.number-sign"],
    ["name: \"demo\\n\"", "string.quoted.double"],
    ["name: 'demo'", "string.quoted.single"],
    ["strict: true", "constant.language.boolean"],
    ["extra: {}", "constant.language.empty"],
    ["deps:", "support.type.property-name"],
    ["  - libs/*", "punctuation.definition.block.sequence.item"],
    ["  - package: json", "support.type.property-name"],
  ];
  const seen = new Set();
  for (const [line, scope] of sample) {
    const tokens = grammar.tokenizeLine(line, vt.INITIAL).tokens;
    if (!tokens.some((t) => t.scopes.some((s) => s.startsWith(scope)))) {
      console.error("FAIL: `" + line + "` has no `" + scope + "` token");
      process.exitCode = 1;
    }
    tokens.forEach((t) => t.scopes.forEach((s) => seen.add(s)));
  }
  for (const scope of ["source.pelbind-manifest", "source.islet-manifest", "source.monorepo-manifest", "source.islet-lock"]) {
    const g = await registry.loadGrammar(scope);
    const t = g && g.tokenizeLine("name: demo  # note", vt.INITIAL).tokens;
    if (!t || !t.some((x) => x.scopes.some((y) => y.startsWith("comment.line.number-sign")))) {
      console.error("FAIL: " + scope + " does not reuse the manifest grammar");
      process.exitCode = 1;
    }
  }
  const noComment = grammar.tokenizeLine("path: a#b", vt.INITIAL).tokens;
  if (noComment.some((t) => t.scopes.some((s) => s.startsWith("comment")))) {
    console.error("FAIL: a `#` inside a word is not a comment");
    process.exitCode = 1;
  }
}

(async () => {
  const grammar = await registry.loadGrammar("source.pelago");
  if (!grammar) throw new Error("the grammar did not load");
  const seen = new Set();
  let lines = 0;
  const run = (text) => {
    let stack = vt.INITIAL;
    for (const line of text.split("\n")) {
      const r = grammar.tokenizeLine(line, stack);
      stack = r.ruleStack;
      lines++;
      for (const t of r.tokens) t.scopes.forEach((s) => seen.add(s));
    }
  };
  const args = process.argv.slice(2);
  if (args.length === 0) run(sample);
  else for (const f of args.flatMap(files)) run(fs.readFileSync(f, "utf8"));

  if (args.length === 0) {
    const rules = require("../package.json").contributes.configurationDefaults["editor.tokenColorCustomizations"].textMateRules;
    const used = [...seen];
    for (const r of rules) for (const sel of r.scope) {
      const scope = sel.replace(/^source\.pelago /, "");
      if (!used.some((s) => s === scope || s.startsWith(scope + "."))) {
        console.error("FAIL: no token gets the scope `" + scope + "` (is the rule dead?)");
        process.exitCode = 1;
      }
    }
  }
  if (args.length === 0) {
    // `step` and `it` are soft keywords: only the word itself may carry the soft scope, never the text before it.
    for (const [line, word] of [["for i in lo..hi step 2 { }", "step"], ["xs.map(~> f(a) + it)", "it"]]) {
      for (const t of grammar.tokenizeLine(line, vt.INITIAL).tokens) {
        const text = line.slice(t.startIndex, t.endIndex);
        if (t.scopes.includes("keyword.other.soft.pelago") && text !== word) {
          console.error("FAIL: `" + text + "` in `" + line + "` is scoped as a soft keyword");
          process.exitCode = 1;
        }
      }
    }
  }
  if (args.length === 0) {
    // `x!` and `x!!` after a name are the short spellings of `inout` and `sink`: scoped like the marks on calls. `!=` and `!x` stay plain operators.
    for (const [line, mark, expected] of [
      ["fn clear(xs!: [int]) { }", "!", true],
      ["fn close(self!!) { }", "!!", true],
      ["finish(scores!!)", "!!", true],
      ["for x! of xs { }", "!", true],
      ["each([total!, data!!] x ~> total += x)", "!", true],
      ["const r = a != b", "!", false],
      ["const r = !done", "!", false],
    ]) {
      const tokens = grammar.tokenizeLine(line, vt.INITIAL).tokens;
      const marked = tokens.some((t) => line.slice(t.startIndex, t.endIndex).startsWith(mark) && t.scopes.includes("keyword.operator.mark.pelago"));
      if (marked !== expected) {
        console.error("FAIL: `" + line + "` " + (expected ? "has no mode mark token" : "has a mode mark token by mistake"));
        process.exitCode = 1;
      }
    }
  }
  if (args.length === 0) await checkManifest();
  console.log("ok: " + lines + " lines tokenized, " + seen.size + " distinct scopes");
})().catch((e) => { console.error("FAIL: " + e.message); process.exit(1); });
