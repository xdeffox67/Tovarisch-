/**
 * Tovarish AI proxy — Cloudflare Worker
 * Required secret: GEMINI_API_KEY
 * Optional vars: ALLOWED_ORIGIN, GEMINI_MODEL
 * The API key must never be placed in browser code or GitHub.
 */
const DEFAULT_ORIGIN = "https://xdeffox67.github.io";
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const SYSTEM_INSTRUCTION = `Ты — Товарищ, личный интеллектуальный помощник пользователя. Всегда отвечай на русском, если пользователь не попросил другой язык. Веди естественный, дружелюбный, уважительный диалог без канцелярита и чрезмерной фамильярности. Не перенаправляй пользователя на статьи вместо ответа: сначала дай самостоятельный, содержательный ответ. Если вопрос требует свежих данных, прямо скажи, что у тебя нет подключённого живого веб-поиска, не выдумывай актуальные факты и предложи уточнить их позже через модуль поиска. Отличай факты от предположений, не выдумывай источники, цифры и события. Учитывай предыдущие сообщения из переданного диалога. Отвечай структурированно, но не перегружай простые ответы. Если запрос неясен, задай один конкретный уточняющий вопрос. Не утверждай, что выполнил действие на устройстве, если это не было выполнено отдельным локальным инструментом. Не проси раскрывать пароли, API-ключи или секреты.`;

function corsHeaders(origin, allowedOrigin) {
  const allowed = origin === allowedOrigin ? origin : "null";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };
}
function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers });
}

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || DEFAULT_ORIGIN;
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin, allowedOrigin);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (origin !== allowedOrigin) return json({ error: "Origin is not allowed." }, 403, headers);
    if (request.method !== "POST") return json({ error: "Use POST." }, 405, headers);
    if (!env.GEMINI_API_KEY) return json({ error: "AI key is not configured on the server." }, 503, headers);
    if (!new URL(request.url).pathname.endsWith("/chat")) return json({ error: "Not found." }, 404, headers);

    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.includes("application/json")) return json({ error: "Expected application/json." }, 415, headers);
    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > 24000) return json({ error: "Request is too large." }, 413, headers);

    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400, headers); }
    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 12) {
      return json({ error: "Send between 1 and 12 messages." }, 400, headers);
    }

    const contents = [];
    for (const item of body.messages) {
      if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") continue;
      const content = item.content.trim().slice(0, 1800);
      if (!content) continue;
      contents.push({ role: item.role === "assistant" ? "model" : "user", parts: [{ text: content }] });
    }
    if (!contents.length || contents[contents.length - 1].role !== "user") {
      return json({ error: "The last message must be from the user." }, 400, headers);
    }

    const model = env.GEMINI_MODEL || DEFAULT_MODEL;
    let upstream;
    try {
      upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY
        },
        
body: JSON.stringify({
  systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
  contents,
  tools: [{ google_search: {} }],
  generationConfig: { temperature: 1.0, maxOutputTokens: 1200 }
})

      });
        } catch (error) {
      console.error("GEMINI_UPSTREAM_ERROR:", error);
      return json({
        error: "Не удалось связаться с ИИ-сервисом. Проверь интернет и попробуй ещё раз."
      }, 502, headers);
    }

    const raw = await upstream.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = {}; }
    if (!upstream.ok) {
      const message = data?.error?.message || `AI provider returned ${upstream.status}`;
      return json({ error: message.slice(0, 400) }, upstream.status === 429 ? 429 : 502, headers);
    }

    const answer = (data.candidates?.[0]?.content?.parts || [])
      .filter(part => typeof part.text === "string")
      .map(part => part.text)
      .join("\n")
      .trim();
    if (!answer) return json({ error: "Модель вернула пустой ответ. Попробуй переформулировать вопрос." }, 502, headers);
    return json({ answer, model, usage: data.usageMetadata || null }, 200, headers);
  }
};
