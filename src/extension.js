// Starts `pelago lsp` and connects VS Code to it, so syntax and type errors show up as squiggles.
const { spawnSync } = require("child_process");
const vscode = require("vscode");
const { LanguageClient, TransportKind } = require("vscode-languageclient/node");

let client;
let status;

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
    "$pelago"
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

async function activate(context) {
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  status.command = "pelago.restartServer";
  setStatus("$(sync~spin) Pelago", "Pelago language server is starting");
  context.subscriptions.push(
    vscode.commands.registerCommand("pelago.run", (arg) => runTask("run", arg)),
    vscode.commands.registerCommand("pelago.build", (arg) => runTask("build", arg)),
    vscode.commands.registerCommand("pelago.check", (arg) => runTask("check", arg)),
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
  await start();
}

async function deactivate() {
  if (client) await client.stop();
}

module.exports = { activate, deactivate };
