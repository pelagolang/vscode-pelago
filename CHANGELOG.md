# Changelog

## Unreleased

- `pelbind.yaml`, the config file of the C header bindings tool, gets its own file icon and the same small YAML colouring as `pelago.yaml`.
- The problem matcher also reads the coming error format of `pelago`, with source lines and error codes. Older versions of `pelago` still work.

## 0.4.1

- `Pelago: Debug Test` now debugs a test. It ran the file's folder, where `pelago` finds no tests under `tests/`; it now runs the package above `tests/` and asks which test when the file has several.
- The Testing view can debug a test as well as run it.

## 0.4.0 (2026-12-18)

- Debugging: a `pelago` debug type (F5, or `Run and Debug`) runs a file or package under `pelago dap` with breakpoints, stepping, the call stack and locals. `Pelago: Debug Test` debugs one test block (launch option `test`). Needs a `pelago` with the `dap` command.
- Tests: a "Run test" code lens above each `test` block, and the Testing view lists every test of the workspace folders (from `pelago test --list --json`) and runs them (`pelago test --json`), with the failing line shown. Needs a `pelago` with the `test` command.
- `pelago.semanticHighlighting` is off by default again (0.3.0 turned it on). The server's semantic tokens took their colours from the theme's generic rules, so Pelago code looked like TypeScript instead of using the Pelago colours.

## 0.3.0

- Run, build and check from the editor: `Pelago: Run File` (also a play button in the editor title and a "Run" code lens above `main`), `Pelago: Build Executable`, `Pelago: Check File or Folder` and `Pelago: Format Workspace`. They run as tasks, with a `$pelago` problem matcher, so errors in the terminal link to the file and line, and the tasks show in `Terminal > Run Task`.
- The "N references" code lens opens the references view when clicked.
- A status bar item shows the state of the language server; click it to restart. `pelago.showStatusBar` turns it off.
- The server now answers document highlight, workspace symbols, folding, selection ranges, inlay hints, type definition, implementation, range formatting, call hierarchy, code lens, extract and inline refactors and the "remove unused imports" and "apply all fixes" source actions (needs a `pelago` from the same release).

## 0.2.0

- `pelago.semanticHighlighting` is now on by default, so the server's semantic tokens refine the colours (functions versus methods, types versus variables). Set it to false to keep only the TextMate colours.
- `islet.yaml`, `monorepo.yaml` and `islet.lock` (the package manager Islet's files) get their own languages with the Islet file icons and the same small YAML colouring as `pelago.yaml`. They use only your theme's colours.
- New snippets: `braid`, `guard`, `defer`, `impl`, `import` and `while`.
- The short spellings `x!` (`inout x`) and `x!!` (`sink x`) get the same scope as the marks on calls (`keyword.operator.mark`), so they look like the call marks. `!=` and `!x` are unchanged.
- The "Pelago Manifest" language now belongs to `pelago.yaml` (the compiler's config file moved from `pelago.toml` to a strict YAML subset): comments, keys, quoted strings, booleans, whole numbers and `- ` list items, in your theme's colours. `pelago.toml` is no longer recognised.

## 0.1.4

- `pelago.toml` is now its own language, "Pelago Manifest", with the Pelago file icon and a small TOML grammar (comments, tables, strings, numbers, dates, arrays, inline tables). It uses only the colours of your theme. Because VS Code gives one language per file, `pelago.toml` is no longer in "TOML" mode, so other TOML extensions stop applying to that one file.

## 0.1.3

- New Pelago icon (monoline P, dot and wave) for the extension, and a `.pel` file icon for editors and icon themes that use the language icon. The icon is not a theme: nothing outside `.pel` files changes. Gallery banner colour matches the brand navy.

## 0.1.1

- First version published by the release workflow (Marketplace and Open VSX on a version tag). No functional changes.

## 0.1.0

- Language server: the extension starts `pelago lsp` (diagnostics, hover, definition, references, completion, outline). Settings `pelago.serverPath` and `pelago.semanticHighlighting`, command `Pelago: Restart Language Server`, and a clear message with an Open Settings button when the binary is missing. Needs VS Code 1.82 or newer.
- New comment syntax: `/// line`, `///* block *///` (nests), `//~ doc line`, `//~* doc block *~//`. Toggle Line Comment now inserts `///`, and a doc line is no longer half-stripped. `//` and `/* */` are marked as errors.

## 0.0.2

- Pelago-only colours through `configurationDefaults` token rules anchored to `source.pelago` (no theme is shipped or changed).
- Icon, gallery banner and repository metadata for the Marketplace and Open VSX.

## 0.0.1

- First TextMate grammar, language configuration and snippets for `.pel` files.
