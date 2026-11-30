// Cloudflare Workers AI: account-scoped endpoint. Used only when the owner
// configures an explicit model, because free catalog ids change.
import { ProviderRequestError, postJson, type FetchLike } from "../http"
import type { AiRequest, Provider, ProviderResult, ProviderSettings, TokenUsage } from "../types"

/** Cloudflare reports no usage; estimate from the request and response size. */
function estimateUsage(request: AiRequest, text: string): TokenUsage {
  const imageChars = request.image ? request.image.data.length : 0
  return {
    inputTokens: Math.ceil((request.system.length + request.user.length + imageChars) / 4),
    outputTokens: Math.ceil(text.length / 4),
  }
}

export function createCloudflareProvider(
  settings: ProviderSettings,
  fetchImpl?: FetchLike,
): Provider {
  if (!settings.accountId) {
    throw new ProviderRequestError("Cloudflare provider requires CLOUDFLARE_ACCOUNT_ID")
  }

  return {
    id: "cloudflare",
    model: settings.model,
    async complete(request: AiRequest, signal: AbortSignal): Promise<ProviderResult> {
      const url = `https://api.cloudflare.com/client/v4/accounts/${settings.accountId}/ai/run/${settings.model}`

      // Cloudflare Workers AI vision models take the image as a base64 data
      // URL in the user content. Text-only tasks never set `image`.
      const userContent = request.image
        ? [
            { type: "text", text: request.user },
            {
              type: "image_url",
              image_url: { url: `data:${request.image.mimeType};base64,${request.image.data}` },
            },
          ]
        : request.user

      const body = (await postJson(
        url,
        {
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: userContent },
          ],
          temperature: request.temperature,
          max_tokens: request.maxOutputTokens,
        },
        { headers: { authorization: `Bearer ${settings.apiKey}` }, signal, fetchImpl },
      )) as { result?: { response?: unknown } }

      const text = body.result?.response
      if (typeof text !== "string" || text.length === 0) {
        throw new ProviderRequestError("Cloudflare returned no result.response")
      }
      return { text, usage: estimateUsage(request, text) }
    },
  }
}
