
/**
 * Tovarish AI proxy — Cloudflare Worker
 *
 * Required secrets:
 * GEMINI_API_KEY
 * TAVILY_API_KEY
 *
 * Optional variables:
 * ALLOWED_ORIGIN
 * GEMINI_MODEL
 */

const DEFAULT_ORIGIN = "https://xdeffox67.github.io";
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

const SYSTEM_INSTRUCTION = `
Ты — Товарищ, личный интеллектуальный помощник пользователя.

Всегда отвечай на русском языке, если пользователь не попросил другой.
Веди естественный, дружелюбный и уважительный диалог.
Не перенаправляй пользователя на статьи вместо ответа.
Сначала дай самостоятельный, содержательный ответ.
Отличай факты от предположений.
Не выдумывай источники, цифры и события.
Учитывай предыдущие сообщения диалога.

Если предоставлены результаты веб-поиска:
- Используй их для ответа.
- Учитывай актуальность информации.
- Не выдавай неподтверждённые сведения за факты.
- При необходимости указывай даты.
- Не придумывай дополнительные источники.

Если веб-поиск не проводился, не утверждай, что проверил интернет.
Не проси пользователя раскрывать пароли или API-ключи.
`;

function corsHeaders(origin, allowedOrigin) {
  return {
    "Access-Control-Allow-Origin":
      origin === allowedOrigin ? origin : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

function needsSearch(text) {
  return /найди|поищи|поиск|проверь в интернете|посмотри в интернете|найди информацию|новости|сегодняшн|актуальн|свежие данные|последн|сейчас|на данный момент|курс валют|погода|расписание|цена на сегодня|когда выйдет|когда состоится|latest|search the web|look up|find online|current|today|recent news|weather|exchange rate/i.test(text);
}

function getSearchTopic(text) {
  if (/новости|news|latest|последн|сегодняшн|событи|today/i.test(text)) {
    return "news";
  }

  if (/акции|бирж|инвестиц|финанс|курс валют|stock|finance/i.test(text)) {
    return "finance";
  }

  return "general";
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

async function searchWeb(query, apiKey) {
  const response = await fetch(
    "https://api.tavily.com/search",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: query.slice(0, 400),
        search_depth: "basic",
        topic: getSearchTopic(query),
        max_results: 5,
        include_answer: false,
        include_raw_content: false
      })
    }
  );

  const raw = await response.text();

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    data = {};
  }

  if (!response.ok) {
    console.error("TAVILY_ERROR:", response.status, raw);

    throw new Error(
      data?.detail ||
      data?.message ||
      `Tavily returned ${response.status}`
    );
  }

  return (Array.isArray(data.results) ? data.results : [])
    .map(item => ({
      title: item.title || "Источник",
      url: safeUrl(item.url),
      content: item.content || "",
      publishedDate: item.published_date || null
    }))
    .filter(item => item.url);
}

function buildSearchContext(sources) {
  return sources.map((source, index) => {
    return [
      `Источник ${index + 1}: ${source.title}`,
      `URL: ${source.url}`,
      source.publishedDate
        ? `Дата публикации: ${source.publishedDate}`
        : "",
      `Содержание: ${source.content}`
    ].filter(Boolean).join("\n");
  }).join("\n\n");
}

function buildFallback(sources) {
  const result = sources.map((source, index) => {
    return [
      `**${index + 1}. ${source.title}**`,
      source.publishedDate
        ? `Дата: ${source.publishedDate}`
        : "",
      source.content || "Описание отсутствует.",
      `[Открыть источник](${source.url})`
    ].filter(Boolean).join("\n\n");
  }).join("\n\n---\n\n");

  return (
    "Сейчас Gemini временно недоступен из-за ограничения API. " +
    "Но Tavily успешно выполнил поиск. Вот найденные материалы:\n\n" +
    result +
    "\n\nЯ пока не смог полноценно проанализировать эти источники."
  );
}

export default {
  async fetch(request, env) {
    const allowedOrigin =
      env.ALLOWED_ORIGIN || DEFAULT_ORIGIN;

    const origin =
      request.headers.get("Origin") || "";

    const headers = corsHeaders(origin, allowedOrigin);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers
      });
    }

    if (origin !== allowedOrigin) {
      return json({
        error: "Origin is not allowed."
      }, 403, headers);
    }

    if (request.method !== "POST") {
      return json({
        error: "Use POST."
      }, 405, headers);
    }

    if (!new URL(request.url).pathname.endsWith("/chat")) {
      return json({
        error: "Not found."
      }, 404, headers);
    }

    if (!env.GEMINI_API_KEY) {
      return json({
        error: "GEMINI_API_KEY is missing."
      }, 503, headers);
    }

    const contentType =
      request.headers.get("Content-Type") || "";

    if (!contentType.includes("application/json")) {
      return json({
        error: "Expected application/json."
      }, 415, headers);
    }

    const length = Number(
      request.headers.get("Content-Length") || 0
    );

    if (length > 24000) {
      return json({
        error: "Request is too large."
      }, 413, headers);
    }

    try {
      const body = await request.json();

      if (
        !Array.isArray(body.messages) ||
        body.messages.length === 0 ||
        body.messages.length > 12
      ) {
        return json({
          error: "Send between 1 and 12 messages."
        }, 400, headers);
      }

      const contents = [];

      for (const item of body.messages) {
        if (
          !item ||
          !["user", "assistant"].includes(item.role) ||
          typeof item.content !== "string"
        ) {
          continue;
        }

        const content = item.content.trim().slice(0, 1800);

        if (!content) continue;

        contents.push({
          role: item.role === "assistant" ? "model" : "user",
          parts: [{ text: content }]
        });
      }

      if (
        !contents.length ||
        contents[contents.length - 1].role !== "user"
      ) {
        return json({
          error: "The last message must be from the user."
        }, 400, headers);
      }

      const lastMessage =
        contents[contents.length - 1];

      const userText =
        lastMessage.parts[0].text;

      let searchUsed = false;
      let sources = [];

      // 1. WEB SEARCH THROUGH TAVILY

      if (needsSearch(userText)) {
        if (!env.TAVILY_API_KEY) {
          return json({
            error: "TAVILY_API_KEY is missing in Cloudflare."
          }, 503, headers);
        }

        try {
          sources = await searchWeb(
            userText,
            env.TAVILY_API_KEY
          );

          searchUsed = true;

          if (sources.length > 0) {
            lastMessage.parts.push({
              text:
                "\n\nРЕЗУЛЬТАТЫ ВЕБ-ПОИСКА TAVILY:\n\n" +
                buildSearchContext(sources) +
                "\n\nИспользуй эти результаты для ответа пользователю."
            });
          }
        } catch (error) {
          console.error("TAVILY_SEARCH_ERROR:", error);

          return json({
            error:
              "Ошибка поиска Tavily: " + error.message
          }, 502, headers);
        }
      }

      // 2. GEMINI GENERATION

      const model =
        env.GEMINI_MODEL || DEFAULT_MODEL;

      let upstream;

      try {
        upstream = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": env.GEMINI_API_KEY
            },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{
                  text: SYSTEM_INSTRUCTION
                }]
              },
              contents,
              generationConfig: {
                temperature: 0.8,
                maxOutputTokens: 1800
              }
            })
          }
        );
      } catch (error) {
        console.error("GEMINI_CONNECTION_ERROR:", error);

        if (sources.length > 0) {
          return json({
            answer: buildFallback(sources),
            model,
            searchUsed: true,
            fallback: true,
            sources
          }, 200, headers);
        }

        return json({
          error: "Не удалось связаться с Gemini."
        }, 502, headers);
      }

      const raw = await upstream.text();

      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        data = {};
      }

      if (!upstream.ok) {
        const message =
          data?.error?.message ||
          `Gemini returned ${upstream.status}`;

        console.error(
          "GEMINI_API_ERROR:",
          upstream.status,
          message
        );

        // If Gemini quota is exhausted,
        // return Tavily results instead of losing the search.

        if (
          upstream.status === 429 &&
          sources.length > 0
        ) {
          return json({
            answer: buildFallback(sources),
            model,
            searchUsed: true,
            fallback: true,
            sources
          }, 200, headers);
        }

        return json({
          error: message.slice(0, 700),
          searchUsed,
          model
        }, upstream.status === 429 ? 429 : 502, headers);
      }

      // 3. EXTRACT GEMINI ANSWER

      const answer =
        (data.candidates?.[0]?.content?.parts || [])
          .filter(part => typeof part.text === "string")
          .map(part => part.text)
          .join("\n")
          .trim();

      if (!answer) {
        return json({
          error: "Gemini returned an empty answer."
        }, 502, headers);
      }

      // 4. APPEND SOURCE LINKS

      let finalAnswer = answer;

      if (sources.length > 0) {
        const sourceList = sources
          .map((source, index) =>
            `${index + 1}. [${source.title}](${source.url})`
          )
          .join("\n");

        finalAnswer +=
          "\n\n**Источники:**\n" + sourceList;
      }

      return json({
        answer: finalAnswer,
        model,
        searchUsed,
        fallback: false,
        sources,
        usage: data.usageMetadata || null
      }, 200, headers);

    } catch (error) {
      console.error("WORKER_ERROR:", error);

      return json({
        error: error.message || "Internal server error."
      }, 500, headers);
    }
  }
};

