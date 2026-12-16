import assert from "node:assert/strict";
import { test } from "node:test";
import { cp, mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../", import.meta.url));

async function freePort() {
    const server = createServer();
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    await new Promise(resolve => server.close(resolve));
    return port;
}

function start(root, args, env) {
    const child = spawn(process.execPath, args, {
        cwd: root,
        env: { ...process.env, VITE_OIDC_PROVIDER: "mock", ...env },
        stdio: ["ignore", "pipe", "pipe"]
    });
    let logs = "";
    child.stdout.on("data", data => (logs += data));
    child.stderr.on("data", data => (logs += data));
    return {
        async ready(url) {
            for (let i = 0; i < 150; i++) {
                if (child.exitCode !== null) throw new Error(logs);
                try {
                    const response = await fetch(url);
                    await response.body?.cancel();
                    return;
                } catch {}
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            throw new Error(logs);
        },
        async stop() {
            if (child.exitCode !== null) return;
            const ended = new Promise(resolve => child.once("exit", resolve));
            child.kill("SIGTERM");
            await ended;
        }
    };
}

for (const prerender of [false, true]) {
    const name = `react-router-framework${prerender ? "-prerendered" : ""}`;
    test(`${name}: independent API and static frontend`, { timeout: 120_000 }, async t => {
        const example = join(repository, "examples", name);
        const root = await mkdtemp(join(tmpdir(), "oidc-rr-spa-example-"));
        t.after(() => rm(root, { recursive: true, force: true }));
        for (const file of [
            "app",
            "public",
            "server",
            "package.json",
            "tsconfig.json",
            "react-router.config.ts"
        ])
            await cp(join(example, file), join(root, file), { recursive: true });
        await writeFile(join(root, ".env"), "VITE_OIDC_PROVIDER=mock\n");
        await mkdir(join(root, "node_modules"));
        for (const dependency of await readdir(join(example, "node_modules"))) {
            if (dependency.startsWith(".")) continue;
            await symlink(
                join(example, "node_modules", dependency),
                join(root, "node_modules", dependency)
            );
        }
        const port = await freePort();
        const apiPort = await freePort();
        const config = (await readFile(join(example, "vite.config.ts"), "utf8"))
            .replace('host: "app.localhost"', 'host: "127.0.0.1"')
            .replace("port: 3000", `port: ${port}`)
            .replace("http://127.0.0.1:3001", `http://127.0.0.1:${apiPort}`)
            .replace("server: {", `server: { fs: { allow: ${JSON.stringify([root, example])} },`);
        await writeFile(join(root, "vite.config.ts"), config);
        const { createTRPCClient, httpBatchLink } = createRequire(join(example, "package.json"))(
            "@trpc/client"
        );
        const origin = `http://127.0.0.1:${port}`;

        async function exerciseApi(label) {
            assert.equal((await fetch(origin + "/api/todos")).status, 401);
            const headers = { Authorization: "Bearer mock-access-token" };
            const created = await fetch(origin + "/api/todos", {
                method: "POST",
                headers: { ...headers, "Content-Type": "application/json" },
                body: JSON.stringify({ name: `${label} REST` })
            });
            assert.equal(created.status, 201);
            const trpc = createTRPCClient({
                links: [httpBatchLink({ url: origin + "/api/trpc", headers: () => headers })]
            });
            await trpc.todos.add.mutate(`${label} tRPC`);
            const todos = await trpc.todos.list.query();
            assert(todos.some(todo => todo.name === `${label} REST`));
            assert(todos.some(todo => todo.name === `${label} tRPC`));
            assert.equal((await fetch(origin + "/api/unknown")).status, 404);
        }

        await t.test("development proxies the independent REST and tRPC API", async () => {
            const api = start(
                root,
                [
                    "--import",
                    join(example, "node_modules/tsx/dist/loader.mjs"),
                    "server/index-node.ts",
                    "--api-only"
                ],
                { API_PORT: String(apiPort) }
            );
            const frontend = start(
                root,
                [
                    "--conditions=development",
                    join(example, "node_modules/@react-router/dev/bin.cjs"),
                    "dev"
                ],
                { NODE_ENV: "development" }
            );
            try {
                await api.ready(`http://127.0.0.1:${apiPort}/api/todos`);
                await frontend.ready(origin);
                await exerciseApi("DEV");
                const page = await fetch(origin + "/todo-list-api", {
                    headers: { Accept: "text/html" }
                });
                assert.equal(page.status, 200);
                assert.match(await page.text(), /application\/x-oidc-spa-pending/);
            } finally {
                await frontend.stop();
                await api.stop();
            }
        });

        await promisify(execFile)(
            process.execPath,
            [join(example, "node_modules/@react-router/dev/bin.cjs"), "build"],
            {
                cwd: root,
                env: { ...process.env, NODE_ENV: "production", VITE_OIDC_PROVIDER: "mock" },
                maxBuffer: 10_000_000
            }
        );
        await promisify(execFile)(
            join(example, "node_modules/esbuild/bin/esbuild"),
            [
                "server/index-node.ts",
                "--bundle",
                "--platform=node",
                "--format=esm",
                "--packages=external",
                "--outfile=dist/server/index.mjs"
            ],
            { cwd: root }
        );

        await t.test("production serves the generated documents and independent backend", async () => {
            const index = await readFile(join(root, "build/client/index.html"), "utf8");
            const fallback = prerender
                ? await readFile(join(root, "build/client/__spa-fallback.html"), "utf8")
                : index;
            assert.equal(/<h1[\s>]/.test(index), prerender);
            assert(!/<h1[\s>]/.test(fallback), "fallback has no application page content");
            const server = start(root, ["dist/server/index.mjs"], {
                NODE_ENV: "production",
                PORT: String(port)
            });
            try {
                await server.ready(origin);
                await exerciseApi("NODE");
                for (const path of [
                    "/",
                    "/todo-list-api",
                    "/todo-list-trpc",
                    "/unknown-page",
                    "/openid-callback/"
                ]) {
                    const response = await fetch(origin + path, {
                        redirect: "manual",
                        headers: { Accept: "text/html" }
                    });
                    assert.equal(response.status, 200, path);
                    assert.equal(response.headers.get("location"), null);
                    assert.equal(await response.text(), path === "/" ? index : fallback);
                }
                if (prerender) {
                    const html = await readFile(
                        join(root, "build/client/inactivity-logout/index.html"),
                        "utf8"
                    );
                    assert.match(html, /<h1>You have been logged out due to inactivity<\/h1>/);
                    assert.equal(await (await fetch(origin + "/inactivity-logout/")).text(), html);
                }
                assert.equal((await fetch(origin + "/assets/missing.js")).status, 404);
            } finally {
                await server.stop();
            }
        });
    });
}
