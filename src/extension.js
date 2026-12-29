// Starts `pelago lsp` and connects VS Code to it, so syntax and type errors show up as squiggles.
const { spawnSync } = require("child_process");
const vscode = require("vscode");
const { LanguageClient, TransportKind } = require("vscode-languageclient/node");

let client;
let status;
let tests;

function serverPath() {
  const configured = vscode.workspace.getConfiguration("pelago").get("serverPath");
  return (configured || "").trim() || "pelago";
}

// True when the binary can be started at all (it prints its keyword list and exits).
function binaryRuns(path) {
  const probe = spawnSync(path, ["keywords"], { timeout: 10000, windowsHide: true });
  return !probe.error;
}

async function reportMissing(path) {
  const open = "Open Settings";
  const choice = await vscode.window.showErrorMessage(
    `Pelago: could not run "${path}". Put pelago on your PATH or set "pelago.serverPath" to the full path of pelago.exe, then reload the window.`,
    open
  );
  if (choice === open) {
    await vscode.commands.executeCommand("workbench.action.openSettings", "pelago.serverPath");
  }
}

async function start() {
  const command = serverPath();
  if (!binaryRuns(command)) {
    setStatus("$(error) Pelago", "Pelago: the language server could not start. Click to retry.");
    await reportMissing(command);
    return;
  }
  const semantic = vscode.workspace.getConfiguration("pelago").get("semanticHighlighting") === true;
  client = new LanguageClient(
    "pelago",
    "Pelago Language Server",
    { command, args: ["lsp"], transport: TransportKind.stdio, options: { shell: false } },
    {
      documentSelector: [{ scheme: "file", language: "pelago" }, { scheme: "untitled", language: "pelago" }],
      middleware: semantic
        ? {}
        : {
            // Off unless the user turns it on: keep only the Pelago TextMate colours.
            provideDocumentSemanticTokens: async () => null,
            provideDocumentSemanticTokensEdits: async () => null,
            provideDocumentRangeSemanticTokens: async () => null,
          },
    }
  );
  await client.start();
  setStatus("$(check) Pelago", "Pelago language server is running. Click to restart.");
}

function setStatus(text, tooltip) {
  if (!status) return;
  status.text = text;
  status.tooltip = tooltip;
  if (vscode.workspace.getConfiguration("pelago").get("showStatusBar") === false) status.hide();
  else status.show();
}

// The file a command works on: the one given (a uri string from a code lens, or a Uri), else the open one.
function targetFile(arg) {
  if (typeof arg === "string") return vscode.Uri.parse(arg).fsPath;
  if (arg && arg.fsPath) return arg.fsPath;
  const ed = vscode.window.activeTextEditor;
  return ed && ed.document.languageId === "pelago" ? ed.document.uri.fsPath : undefined;
}

function pelagoTask(command, target) {
  const def = { type: "pelago", command, path: target };
  const args = command === "fmt" ? ["fmt", target] : [command, target];
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  const task = new vscode.Task(
    def,
    folder || vscode.TaskScope.Workspace,
    `${command} ${require("path").basename(target)}`,
    "pelago",
    new vscode.ShellExecution(serverPath(), args),
    ["$pelago", "$pelago-full"]
  );
  if (command === "build") task.group = vscode.TaskGroup.Build;
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, clear: true, panel: vscode.TaskPanelKind.Shared };
  return task;
}

async function runTask(command, arg) {
  const target = targetFile(arg) || (vscode.workspace.workspaceFolders || [])[0]?.uri.fsPath;
  if (!target) {
    vscode.window.showWarningMessage("Pelago: open a .pel file or a folder first.");
    return;
  }
  if (vscode.window.activeTextEditor && command !== "check") await vscode.workspace.saveAll(false);
  await vscode.tasks.executeTask(pelagoTask(command, target));
}

// ---- Tests ---------------------------------------------------------------------------------------
// `pelago test --list --json` finds the blocks; `pelago test --json` runs them. Each folder of the
// workspace is one package.

function runPelago(args, cwd) {
  return new Promise((resolve) => {
    const cp = require("child_process");
    cp.execFile(serverPath(), args, { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) =>
      resolve({ error, stdout: String(stdout || ""), stderr: String(stderr || "") })
    );
  });
}

function lastJson(stdout) {
  const lines = stdout.trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith("[")) {
      try {
        return JSON.parse(lines[i]);
      } catch (e) {
        return undefined;
      }
    }
  }
  return undefined;
}

// The package a file under `tests/` belongs to: the folder that holds `tests`. `pelago` finds tests only
// when it is given that folder, not `tests` or a file inside it.
function testPackageOf(file) {
  const path = require("path");
  const parts = file.split(path.sep);
  const at = parts.slice(0, -1).lastIndexOf("tests");
  return at > 0 ? parts.slice(0, at).join(path.sep) || path.sep : undefined;
}

const labelOf = (t) => (t.name ? `${t.module}: ${t.name}` : `${t.module}:${t.line}`);

function debugPackageTest(uri, program, label) {
  return vscode.debug.startDebugging(vscode.workspace.getWorkspaceFolder(uri), {
    type: "pelago", request: "launch", name: `Debug test ${label}`, program, test: label,
  });
}

// "Debug Test": debug one test of a file under `tests/`, asking which when the file has several.
async function debugTest(uri, label) {
  const path = require("path");
  const file = uri ? vscode.Uri.parse(String(uri)) : vscode.window.activeTextEditor?.document.uri;
  if (!file) return;
  const program = testPackageOf(file.fsPath);
  if (!program) {
    vscode.window.showInformationMessage("Pelago runs tests from a tests/ folder. Open a file in one, then use Debug Test.");
    return;
  }
  await vscode.workspace.saveAll(false);
  if (!label) {
    const r = await runPelago(["test", "--list", "--json", program], program);
    const list = lastJson(r.stdout);
    if (!list) {
      vscode.window.showErrorMessage(`Could not list the tests: ${r.stderr || r.error?.message || "no output"}`);
      return;
    }
    const labels = list.filter((t) => path.relative(t.file, file.fsPath) === "").map(labelOf);
    if (!labels.length) {
      vscode.window.showInformationMessage("This file has no tests.");
      return;
    }
    label = labels.length === 1 ? labels[0] : await vscode.window.showQuickPick(labels, { placeHolder: "Test to debug" });
    if (!label) return;
  }
  return debugPackageTest(file, program, label);
}

function setupTests(context) {
  tests = vscode.tests.createTestController("pelago", "Pelago");
  context.subscriptions.push(tests);
  const refresh = async () => {
    for (const folder of vscode.workspace.workspaceFolders || []) {
      const r = await runPelago(["test", "--list", "--json", folder.uri.fsPath], folder.uri.fsPath);
      const list = lastJson(r.stdout);
      if (!list) continue;
      const keep = new Set();
      for (const t of list) {
        const id = `${folder.uri.fsPath}::${labelOf(t)}`;
        keep.add(id);
        let item = tests.items.get(id);
        if (!item) {
          item = tests.createTestItem(id, t.name || `line ${t.line}`, vscode.Uri.file(t.file));
          item.description = t.module;
          item.pelago = { folder: folder.uri.fsPath, label: labelOf(t) };
          tests.items.add(item);
        }
        item.range = new vscode.Range(t.line - 1, 0, t.line - 1, 4);
      }
      tests.items.forEach((item) => {
        if (item.pelago && item.pelago.folder === folder.uri.fsPath && !keep.has(item.id)) tests.items.delete(item.id);
      });
    }
  };
  tests.refreshHandler = refresh;
  tests.resolveHandler = async () => refresh();
  const run = async (request, token) => {
    const run = tests.createTestRun(request);
    const items = [];
    (request.include || collect(tests.items)).forEach((i) => items.push(i));
    const byFolder = new Map();
    for (const item of items) {
      if (!item.pelago) continue;
      run.started(item);
      if (!byFolder.has(item.pelago.folder)) byFolder.set(item.pelago.folder, []);
      byFolder.get(item.pelago.folder).push(item);
    }
    for (const [folder, group] of byFolder) {
      if (token.isCancellationRequested) break;
      // One run of the folder gives every result; the chosen ones are read from it.
      const r = await runPelago(["test", "--json", folder], folder);
      const results = lastJson(r.stdout);
      for (const item of group) {
        const res = results && results.find((x) => labelOf(x) === item.pelago.label);
        if (!res) {
          run.errored(item, new vscode.TestMessage(r.stderr || "pelago test did not report this test"));
        } else if (res.outcome === "passed") {
          run.passed(item);
        } else {
          const m = new vscode.TestMessage(res.message);
          const at = /:(\d+)$/.exec(res.message);
          if (at) m.location = new vscode.Location(vscode.Uri.file(res.file), new vscode.Position(Number(at[1]) - 1, 0));
          run.failed(item, m);
        }
        if (res && res.output) run.appendOutput(res.output.replace(/\r?\n/g, "\r\n") + "\r\n", undefined, item);
      }
    }
    run.end();
  };
  const collect = (items) => {
    const out = [];
    items.forEach((i) => out.push(i));
    return out;
  };
  tests.createRunProfile("Run", vscode.TestRunProfileKind.Run, run, true);
  // Debugging takes one test at a time: the first one chosen.
  const debug = async (request) => {
    const item = (request.include || collect(tests.items)).find((i) => i.pelago);
    if (!item) return;
    await vscode.workspace.saveAll(false);
    await debugPackageTest(item.uri, item.pelago.folder, item.pelago.label);
  };
  tests.createRunProfile("Debug", vscode.TestRunProfileKind.Debug, debug, true);
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((d) => {
      if (d.languageId === "pelago") refresh();
    })
  );
  refresh();
}

async function activate(context) {
  // Debugging: the adapter is `pelago dap`, speaking the Debug Adapter Protocol on stdio.
  context.subscriptions.push(
    vscode.debug.registerDebugAdapterDescriptorFactory("pelago", {
      createDebugAdapterDescriptor: () => new vscode.DebugAdapterExecutable(serverPath(), ["dap"]),
    }),
    vscode.debug.registerDebugConfigurationProvider("pelago", {
      resolveDebugConfiguration: (folder, config) => {
        if (!config.type && !config.request && !config.name) {
          config = { type: "pelago", request: "launch", name: "Debug current file", program: "${file}" };
        }
        if (!config.program) config.program = "${file}";
        return config;
      },
    }),
    vscode.commands.registerCommand("pelago.debugTest", debugTest),
  );
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  status.command = "pelago.restartServer";
  setStatus("$(sync~spin) Pelago", "Pelago language server is starting");
  context.subscriptions.push(
    vscode.commands.registerCommand("pelago.run", (arg) => runTask("run", arg)),
    vscode.commands.registerCommand("pelago.build", (arg) => runTask("build", arg)),
    vscode.commands.registerCommand("pelago.check", (arg) => runTask("check", arg)),
    // The "Run test" lens: the test's label is the filter, the folder of the file is the package.
    vscode.commands.registerCommand("pelago.runTest", async (uri, label) => {
      const file = vscode.Uri.parse(uri);
      const folder = vscode.workspace.getWorkspaceFolder(file);
      const target = folder ? folder.uri.fsPath : file.fsPath;
      await vscode.workspace.saveAll(false);
      const folderArg = target;
      const task = new vscode.Task(
        { type: "pelago", command: "test", path: target },
        folder || vscode.TaskScope.Workspace,
        `test ${label}`,
        "pelago",
        new vscode.ShellExecution(serverPath(), ["test", "--filter", label, folderArg]),
        ["$pelago", "$pelago-full"]
      );
      task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, clear: true, panel: vscode.TaskPanelKind.Shared };
      await vscode.tasks.executeTask(task);
    }),
    vscode.commands.registerCommand("pelago.runAllTests", () => vscode.commands.executeCommand("testing.runAll")),
    vscode.commands.registerCommand("pelago.format", async () => {
      const folder = (vscode.workspace.workspaceFolders || [])[0];
      if (folder) await vscode.tasks.executeTask(pelagoTask("fmt", folder.uri.fsPath));
    }),
    // The code lens "N references": the editor's own references view wants editor types.
    vscode.commands.registerCommand("pelago.showReferences", async (uri, position, locations) => {
      if (!client) return;
      const conv = client.protocol2CodeConverter;
      await vscode.commands.executeCommand(
        "editor.action.showReferences",
        vscode.Uri.parse(uri),
        conv.asPosition(position),
        locations.map((l) => conv.asLocation(l))
      );
    }),
    vscode.tasks.registerTaskProvider("pelago", {
      provideTasks: () => {
        const file = targetFile();
        return file ? ["run", "build", "check"].map((c) => pelagoTask(c, file)) : [];
      },
      resolveTask: (task) => {
        const d = task.definition;
        const target = d.path || targetFile();
        return d.command && target ? pelagoTask(d.command, target) : undefined;
      },
    }),
    status,
    vscode.commands.registerCommand("pelago.restartServer", async () => {
      if (client) {
        await client.stop();
        client = undefined;
      }
      setStatus("$(sync~spin) Pelago", "Pelago language server is restarting");
      await start();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("pelago.serverPath") || e.affectsConfiguration("pelago.semanticHighlighting")) {
        vscode.window
          .showInformationMessage("Pelago: restart the language server to apply the new setting.", "Restart")
          .then((c) => c && vscode.commands.executeCommand("pelago.restartServer"));
      }
    })
  );
  setupTests(context);
  await start();
}

async function deactivate() {
  if (client) await client.stop();
}

module.exports = { activate, deactivate };
