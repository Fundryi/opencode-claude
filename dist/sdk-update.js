import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { log } from "./log.js";
const SDK_PACKAGE = "@anthropic-ai/claude-agent-sdk";
const STALE_LOCK_MS = 10 * 60_000;
let checked = false;
function installedVersion(root) {
    try {
        const pkg = JSON.parse(readFileSync(join(root, "node_modules", SDK_PACKAGE, "package.json"), "utf8"));
        return typeof pkg?.version === "string" ? pkg.version : undefined;
    }
    catch {
        return undefined;
    }
}
function resolvesFrom(root, name) {
    for (let dir = root;; dir = dirname(dir)) {
        if (existsSync(join(dir, "node_modules", name, "package.json")))
            return true;
        if (dirname(dir) === dir)
            return false;
    }
}
function dependenciesResolve(root) {
    return resolvesFrom(root, SDK_PACKAGE) && resolvesFrom(root, "zod");
}
function takeLock(path) {
    try {
        closeSync(openSync(path, "wx"));
        return true;
    }
    catch { }
    try {
        if (Date.now() - statSync(path).mtimeMs < STALE_LOCK_MS)
            return false;
        unlinkSync(path);
        closeSync(openSync(path, "wx"));
        return true;
    }
    catch {
        return false;
    }
}
function releaseLock(path) {
    try {
        unlinkSync(path);
    }
    catch { }
}
function runInstaller(root, bunArgs, npmArgs, done) {
    const attempts = [
        ["bun", bunArgs],
        process.platform === "win32"
            ? ["cmd.exe", ["/d", "/s", "/c", "npm", ...npmArgs]]
            : ["npm", npmArgs],
    ];
    const next = (index) => {
        const [command, args] = attempts[index];
        let settled = false;
        const child = spawn(command, args, {
            cwd: root,
            detached: true,
            stdio: "ignore",
            windowsHide: true,
        });
        child.on("error", (err) => {
            if (settled)
                return;
            settled = true;
            if (index + 1 < attempts.length)
                next(index + 1);
            else
                done(null, err);
        });
        child.on("exit", (code) => {
            if (settled)
                return;
            settled = true;
            done(code);
        });
        child.unref();
    };
    next(0);
}
function installDependencies(root, lock) {
    if (!takeLock(lock))
        return;
    if (dependenciesResolve(root)) {
        releaseLock(lock);
        return;
    }
    log.warn("[opencode-claude] installing the plugin's packages");
    runInstaller(root, ["install", "--production", "--omit=optional"], ["install", "--omit=dev", "--omit=optional", "--no-package-lock", "--no-audit", "--no-fund"], (code, error) => {
        releaseLock(lock);
        if (code === 0 && dependenciesResolve(root)) {
            log.warn("[opencode-claude] installed the plugin's packages", { sdk: installedVersion(root) });
        }
        else {
            log.warn("[opencode-claude] could not install the plugin's packages; it needs Bun or Node.js (npm) on PATH", {
                code,
                error: error?.message,
            });
        }
    });
}
export async function updateAgentSdk(moduleFile = fileURLToPath(import.meta.url)) {
    if (checked)
        return;
    checked = true;
    if (basename(dirname(moduleFile)) !== "dist")
        return;
    const root = dirname(dirname(moduleFile));
    const lock = join(root, "node_modules", ".sdk-update.lock");
    let locked = false;
    try {
        if (!dependenciesResolve(root)) {
            mkdirSync(join(root, "node_modules"), { recursive: true });
            installDependencies(root, lock);
            return;
        }
        if (process.env.OPENCODE_CLAUDE_SDK_UPDATE === "0")
            return;
        const installed = installedVersion(root);
        if (!installed)
            return;
        const res = await fetch(`https://registry.npmjs.org/${SDK_PACKAGE}/latest`, {
            signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok)
            return;
        const latest = (await res.json()).version;
        if (typeof latest !== "string" || latest === installed)
            return;
        if (!takeLock(lock))
            return;
        locked = true;
        if (installedVersion(root) === latest) {
            releaseLock(lock);
            return;
        }
        await import(SDK_PACKAGE);
        runInstaller(root, ["add", `${SDK_PACKAGE}@^${latest}`, "--omit=optional"], ["install", `${SDK_PACKAGE}@^${latest}`, "--omit=optional", "--no-package-lock", "--no-audit", "--no-fund"], (code, error) => {
            releaseLock(lock);
            if (code === 0) {
                log.warn("[opencode-claude] Claude Agent SDK updated; used after the next restart", {
                    from: installed,
                    to: installedVersion(root),
                });
            }
            else {
                log.warn("[opencode-claude] Claude Agent SDK update failed", {
                    to: latest,
                    code,
                    error: error?.message,
                });
            }
        });
    }
    catch (err) {
        if (locked)
            releaseLock(lock);
        log.warn("[opencode-claude] could not check for a newer Claude Agent SDK", err instanceof Error ? err.message : err);
    }
}
