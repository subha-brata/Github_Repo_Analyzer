import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const services = [
    {
        name: "server",
        args: [
            path.join(rootDir, "node_modules", "nodemon", "bin", "nodemon.js"),
            "--ignore",
            "frontend/",
            "--env-file=.env",
            "index.js"
        ]
    },
    {
        name: "frontend",
        args: [
            path.join(rootDir, "node_modules", "next", "dist", "bin", "next"),
            "dev",
            "frontend",
            "-p",
            process.env.FRONTEND_PORT || "3001"
        ]
    }
];

function pipePrefixed(stream, target, label) {
    let buffer = "";
    stream.on("data", (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
            target.write(`[${label}] ${line}\n`);
        }
    });
    stream.on("end", () => {
        if (buffer) target.write(`[${label}] ${buffer}\n`);
    });
}

const children = [];
let shuttingDown = false;

function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
        if (!child.killed) child.kill("SIGTERM");
    }
    setTimeout(() => process.exit(exitCode), 250);
}

for (const svc of services) {
    const child = spawn(process.execPath, svc.args, {
        cwd: rootDir,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"]
    });

    pipePrefixed(child.stdout, process.stdout, svc.name);
    pipePrefixed(child.stderr, process.stderr, svc.name);

    child.on("exit", (code) => {
        if (!shuttingDown) {
            console.error(`[${svc.name}] exited with code ${code ?? 0}`);
            shutdown(code ?? 0);
        }
    });

    children.push(child);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
