// Groq: OpenAI-compatible chat completions with JSON mode. Free tier is the
// high-volume extraction workhorse.
import { ProviderRequestError, postJson, type FetchLike } from "../http"
import type { AiRequest, Provider, ProviderResult, ProviderSettings, TokenUsage } from "../types"

function usageOf(body: unknown): TokenUsage | undefined {
  const usage = (body as { usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } }).usage
  if (!usage) return undefined
  const inputTokens = Number(usage.prompt_tokens ?? 0)
  const outputTokens = Number(usage.completion_tokens ?? 0)
  if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens)) return undefined
  return { inputTokens, outputTokens }
}

export function createGroqProvider(
  settings: ProviderSettings,
  fetchImpl?: FetchLike,
): Provider {
  return {
    id: "groq",
    model: settings.model,
    async complete(request: AiRequest, signal: AbortSignal): Promise<ProviderResult> {
      const body = (await postJson(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          model: settings.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
          temperature: request.temperature,
          max_tokens: request.maxOutputTokens,
          response_format: { type: "json_object" },
        },
        { headers: { authorization: `Bearer ${settings.apiKey}` }, signal, fetchImpl },
      )) as { choices?: { message?: { content?: unknown } }[] }

      const content = body.choices?.[0]?.message?.content
      if (typeof content !== "string" || content.length === 0) {
        throw new ProviderRequestError("Groq returned no message content")
      }
      return { text: content, usage: usageOf(body) }
    },
  }
}
