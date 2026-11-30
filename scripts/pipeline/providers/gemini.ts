// Gemini: generateContent with a JSON response MIME type. Free tier is used
// for long pages and second-model verification.
import { ProviderRequestError, postJson, type FetchLike } from "../http"
import type { AiRequest, Provider, ProviderResult, ProviderSettings, TokenUsage } from "../types"

function usageOf(body: unknown): TokenUsage | undefined {
  const metadata = (body as { usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown } })
    .usageMetadata
  if (!metadata) return undefined
  const inputTokens = Number(metadata.promptTokenCount ?? 0)
  const outputTokens = Number(metadata.candidatesTokenCount ?? 0)
  if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens)) return undefined
  return { inputTokens, outputTokens }
}

export function createGeminiProvider(
  settings: ProviderSettings,
  fetchImpl?: FetchLike,
): Provider {
  return {
    id: "gemini",
    model: settings.model,
    async complete(request: AiRequest, signal: AbortSignal): Promise<ProviderResult> {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${settings.model}:generateContent`

      // A vision request attaches the image as an inline data part alongside
      // the text. Text-only tasks never set `image`, so the body is unchanged.
      const userParts: Array<Record<string, unknown>> = [{ text: request.user }]
      if (request.image) {
        userParts.push({ inlineData: { mimeType: request.image.mimeType, data: request.image.data } })
      }

      const body = (await postJson(
        url,
        {
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: "user", parts: userParts }],
          generationConfig: {
            temperature: request.temperature,
            maxOutputTokens: request.maxOutputTokens,
            responseMimeType: "application/json",
          },
        },
        { headers: { "x-goog-api-key": settings.apiKey }, signal, fetchImpl },
      )) as {
        candidates?: { content?: { parts?: { text?: unknown }[] } }[]
      }

      const text = body.candidates?.[0]?.content?.parts?.[0]?.text
      if (typeof text !== "string" || text.length === 0) {
        throw new ProviderRequestError("Gemini returned no candidate text")
      }
      return { text, usage: usageOf(body) }
    },
  }
}
