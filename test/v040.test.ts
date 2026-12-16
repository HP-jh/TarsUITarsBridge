import { describe, it } from "node:test";
import assert from "node:assert";
import http from "node:http";
import {
  screenshot, click, typeText, scroll, browserOpen,
  tsgGatewayStatus, tsgMeshPeers, tsgRegistryEntry,
} from "../src/tools.js";

function listen(handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void): Promise<{ url: string; close: () => Promise<void>; hits: string[] }> {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c.toString(); });
    req.on("end", () => {
      hits.push(`${req.method} ${req.url} auth=${req.headers.authorization || ""}`);
      handler(req, body, res);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({ url: `http://127.0.0.1:${addr.port}`, close: () => new Promise((r) => server.close(() => r())), hits });
    });
  });
}

describe("v0.4.0 real UI-TARS endpoint", () => {
  it("calls real endpoint for screenshot/click/type/scroll/browser_open", async () => {
    const srv = await listen((req, body, res) => {
      const data = JSON.parse(body);
      res.setHeader("Content-Type", "application/json");
      if (data.action === "screenshot") {
        res.end(JSON.stringify({ success: true, imageBase64: "UkVBTA==", format: "png", width: 1280, height: 720 }));
      } else if (data.action === "browser_open") {
        res.end(JSON.stringify({ success: true, url: data.arguments.url }));
      } else {
        res.end(JSON.stringify({ success: true }));
      }
    });
    try {
      const cfg = { endpoint: srv.url, apiKey: "sk-real-key-123456", model: "ui-tars-1.5-7b", timeoutMs: 5000 };
      const shot = await screenshot(cfg, { format: "png" });
      assert.strictEqual(shot.success, true);
      assert.strictEqual(shot.mock, false);
      assert.strictEqual(shot.imageBase64, "UkVBTA==");
      assert.strictEqual(shot.width, 1280);
      const c = await click(cfg, { x: 10, y: 20 });
      assert.strictEqual(c.success, true);
      assert.strictEqual(c.mock, false);
      assert.strictEqual((await typeText(cfg, { text: "hello" })).mock, false);
      assert.strictEqual((await scroll(cfg, { direction: "down", amount: 120 })).mock, false);
      const b = await browserOpen(cfg, { url: "https://example.com" });
      assert.strictEqual(b.success, true);
      assert.strictEqual(b.mock, false);
      assert.ok(srv.hits.length === 5);
      assert.ok(srv.hits.every((h) => h.includes("POST / ") && h.includes("Bearer sk-real-key-123456")));
    } finally {
      await srv.close();
    }
  });

  it("returns error when endpoint fails", async () => {
    const srv = await listen((_req, _body, res) => {
      res.statusCode = 500;
      res.end("upstream down");
    });
    try {
      const r = await click({ endpoint: srv.url, timeoutMs: 2000 }, { x: 1, y: 2 });
      assert.strictEqual(r.success, false);
      assert.ok((r.error || "").includes("500"));
    } finally {
      await srv.close();
    }
  });
});

describe("v0.4.0 TSG gateway/mesh integration", () => {
  it("reads TSG health and mesh peers with token headers", async () => {
    const srv = await listen((req, _body, res) => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/health") {
        res.end(JSON.stringify({ status: "ok", version: "5.5.96" }));
      } else if (req.url === "/api/mesh/members") {
        res.end(JSON.stringify({ members: [{ nodeId: "peer-1", caps: ["browser-automation"] }] }));
      } else {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "not found" }));
      }
    });
    try {
      const cfg = { tsgEndpoint: srv.url, tsgToken: "tok-tsg", timeoutMs: 2000 };
      const health = await tsgGatewayStatus(cfg, {});
      assert.strictEqual(health.success, true);
      assert.strictEqual(health.reachable, true);
      assert.strictEqual(health.version, "5.5.96");
      const peers = await tsgMeshPeers(cfg, {});
      assert.strictEqual(peers.success, true);
      assert.strictEqual(peers.members.length, 1);
      assert.ok(srv.hits.some((h) => h.includes("Bearer tok-tsg")));
      const entry = await tsgRegistryEntry(cfg, {});
      const parsed = JSON.parse(entry.registryJson);
      assert.ok(parsed.capabilities.includes("tsg_mesh_peers"));
      assert.ok(parsed.meshRoles.includes("browser-automation"));
      assert.ok(!entry.registryJson.includes("tok-tsg"), "registry JSON 不应泄露 TSG Token");
    } finally {
      await srv.close();
    }
  });
});
