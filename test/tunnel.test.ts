import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import http from "node:http";
import { describe, expect, it } from "vitest";
import { startQuickTunnel } from "../src/transport/tunnel.js";

describe("quick tunnel", () => {
  it("connects when cloudflared is available", async () => {
    if (process.env.LOCAL_COMPUTER_MCP_TUNNEL_TEST !== "1") {
      console.warn("Skipping live Cloudflare quick tunnel; set LOCAL_COMPUTER_MCP_TUNNEL_TEST=1 to enable");
      return;
    }
    const port = await new Promise<number>((resolve, reject) => {
      const server = http.createServer((_request, response) => response.end("ok"));
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("No listen address"));
      });
      server.on("error", reject);
    });
    const tunnel = await startQuickTunnel(port);
    expect(tunnel.url).toMatch(/^https:\/\/[A-Za-z0-9.-]+\.trycloudflare\.com$/);
    tunnel.child.kill("SIGTERM");
  });
});
