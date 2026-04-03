import { readFileSync } from "fs";
import { join } from "path";

// Load .env
const envPath = join(import.meta.dir, ".env");
const envContent = readFileSync(envPath, "utf-8");
const env: Record<string, string> = {};
for (const line of envContent.split("\n")) {
  const [key, ...rest] = line.split("=");
  if (key && rest.length) env[key.trim()] = rest.join("=").trim();
}

const API_KEY = env.ANTHROPIC_AUTH_TOKEN || "";
const BASE_URL = env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
const MODEL = env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";

console.log(`[server] API: ${BASE_URL}, Model: ${MODEL}`);

const server = Bun.serve({
  port: 3099,
  async fetch(req) {
    const url = new URL(req.url);

    // CORS preflight
    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    // Chat API — proxy to Anthropic-compatible endpoint
    if (url.pathname === "/api/chat" && req.method === "POST") {
      try {
        const body = await req.json();
        const { messages } = body;

        // Detect if any message has multi-modal content (array)
        const hasMultiModal = messages.some(
          (m: any) => Array.isArray(m.content)
        );

        // Strip base64 image data for logging (just show structure)
        if (hasMultiModal) {
          const totalSize = JSON.stringify(messages).length;
          console.log(`[api] Multi-modal request, body size: ${(totalSize / 1024).toFixed(1)}KB`);
        }

        const apiBody: any = {
          model: MODEL,
          max_tokens: 16000,
          messages,
          stream: true,
        };

        // Only enable thinking for text-only messages
        if (!hasMultiModal) {
          apiBody.thinking = {
            type: "enabled",
            budget_tokens: 10000,
          };
          apiBody.max_tokens = 32000;
        }

        const bodyStr = JSON.stringify(apiBody);
        console.log(`[api] Sending request, size: ${(bodyStr.length / 1024).toFixed(1)}KB, multi-modal: ${hasMultiModal}`);

        const apiRes = await fetch(`${BASE_URL}/v1/messages`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": API_KEY,
            "anthropic-version": "2023-06-01",
          },
          body: bodyStr,
        });

        if (!apiRes.ok) {
          const errText = await apiRes.text();
          console.error(`[api error] status=${apiRes.status}, body=${errText.slice(0, 500)}`);

          // If 502/504 with multi-modal, provide helpful hint
          let hint = "";
          if ((apiRes.status === 502 || apiRes.status === 504) && hasMultiModal) {
            hint = "The API rejected the image. The image may be too large or the format may not be supported. Try with a smaller image.";
          }

          return new Response(
            JSON.stringify({ error: errText, hint }),
            {
              status: apiRes.status,
              headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
              },
            }
          );
        }

        // Stream SSE back to client
        return new Response(apiRes.body, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
            "Access-Control-Allow-Origin": "*",
          },
        });
      } catch (err: any) {
        console.error("[server error]", err);
        return new Response(
          JSON.stringify({ error: err.message }),
          {
            status: 500,
            headers: {
              "Content-Type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          }
        );
      }
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`\n  API Server: http://localhost:${server.port}`);
