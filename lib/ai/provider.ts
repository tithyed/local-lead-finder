import Anthropic from '@anthropic-ai/sdk'
import { prismaUnscoped } from '@/lib/db'
import { decryptSecret } from '@/lib/crypto'
import { DEFAULT_AI_CONFIG, parseAiConfig, type AiProvider, type AiSourceConfig } from './config'

export { DEFAULT_AI_CONFIG, parseAiConfig }
export type { AiProvider, AiSourceConfig }

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
// Web aramalı araştırma turu 100 sn'yi bulabiliyor; asılı kalmaktansa temiz hata verilir.
const OPENROUTER_TIMEOUT_MS = 120_000
const ANTHROPIC_WEB_SEARCH = { type: 'web_search_20260209', name: 'web_search', max_uses: 8 }

// Kullanıcıya gösterilebilir, ne yapılacağını söyleyen hatalar.
export class AiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AiError'
  }
}

export interface AiToolSpec {
  name: string
  description: string
  /** JSON Schema — strict mod için additionalProperties:false ve tam required listesi şart. */
  schema: Record<string, unknown>
}

export interface AiRunOptions {
  system: string
  user: string
  tool: AiToolSpec
  /** Web araması yalnız keşif için gerekli; skorlamada kapalı tutulur (hız + maliyet). */
  webSearch?: boolean
  effort?: 'low' | 'medium' | 'high'
  maxTokens?: number
}

export interface AiClient {
  provider: AiProvider
  model: string
  run<T>(opts: AiRunOptions): Promise<T>
}

function envKeyFor(provider: AiProvider): string | undefined {
  const raw =
    provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.OPENROUTER_API_KEY
  const trimmed = raw?.trim()
  return trimmed && !trimmed.startsWith('your_') ? trimmed : undefined
}

/** DB'deki kaynak kaydından yapılandırma + çözülmüş API anahtarını okur. */
export async function loadAiSource(
  sourceCode: string
): Promise<{ config: AiSourceConfig; apiKey: string }> {
  const source = await prismaUnscoped.searchSource.findUnique({ where: { code: sourceCode } })
  if (!source) {
    throw new AiError(
      `"${sourceCode}" data source is not configured. Add it under Super Admin › Data Sources.`
    )
  }
  if (!source.enabledGlobally) {
    throw new AiError(`"${source.name}" source is disabled. Enable it under Super Admin › Data Sources.`)
  }

  const config = parseAiConfig(source.config)

  let apiKey = envKeyFor(config.provider)
  if (source.credentialsEnc) {
    try {
      apiKey = decryptSecret(source.credentialsEnc)
    } catch {
      throw new AiError(
        `The saved API key for "${source.name}" could not be decrypted (SECRETS_MASTER_KEY may have changed). Re-enter the key under Data Sources.`
      )
    }
  }
  if (!apiKey) {
    throw new AiError(
      `No API key is configured for "${source.name}". Enter the key under Super Admin › Data Sources.`
    )
  }

  return { config, apiKey }
}

export function createAiClient(config: AiSourceConfig, apiKey: string): AiClient {
  return config.provider === 'anthropic'
    ? anthropicClient(config, apiKey)
    : openRouterClient(config, apiKey)
}

export async function getAiClient(sourceCode: string): Promise<AiClient> {
  const { config, apiKey } = await loadAiSource(sourceCode)
  return createAiClient(config, apiKey)
}

// ---------------------------------------------------------------- Anthropic

function anthropicClient(config: AiSourceConfig, apiKey: string): AiClient {
  const client = new Anthropic({ apiKey, maxRetries: 2 })

  return {
    provider: 'anthropic',
    model: config.model,
    async run<T>(opts: AiRunOptions): Promise<T> {
      const useWebSearch = opts.webSearch !== false && config.webSearch
      const submitTool = {
        name: opts.tool.name,
        description: opts.tool.description,
        input_schema: opts.tool.schema,
        strict: true,
      }
      // web_search sunucu tarafı araç; SDK 0.115 tiplerinde henüz yok, bu yüzden cast gerekiyor.
      const tools = (useWebSearch ? [ANTHROPIC_WEB_SEARCH, submitTool] : [submitTool]) as any

      const messages: Anthropic.MessageParam[] = [{ role: 'user', content: opts.user }]
      let nudged = false

      for (let attempt = 0; attempt < 6; attempt++) {
        const stream = client.messages.stream({
          model: config.model,
          max_tokens: opts.maxTokens ?? 16000,
          system: opts.system,
          tools,
          // Web araması varsa modelin önce arama yapması gerekir; zorlama yapılamaz.
          tool_choice: useWebSearch ? { type: 'auto' } : { type: 'tool', name: opts.tool.name },
          output_config: { effort: opts.effort ?? 'medium' },
          messages,
        } as any)
        const response = await stream.finalMessage()

        if (response.stop_reason === 'refusal') {
          throw new AiError(
            'The model rejected this request for security reasons. Simplify the search criteria and try again.'
          )
        }

        const submitted = response.content.find(
          (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === opts.tool.name
        )
        if (submitted) return submitted.input as T

        messages.push({ role: 'assistant', content: response.content })

        // Sunucu tarafı araç döngüsü sınırına takıldı — aynı isteği yeniden göndermek devam ettirir.
        if (response.stop_reason === 'pause_turn') continue

        if (!nudged) {
          nudged = true
          messages.push({
            role: 'user',
            content: `Do not return the result as text. Return it by calling the "${opts.tool.name}" tool.`,
          })
          continue
        }

        throw new AiError('The model did not return a response in the expected format. Please try again.')
      }

      throw new AiError('The model could not reach a result within the step limit. Reduce the result count and try again.')
    },
  }
}

// --------------------------------------------------------------- OpenRouter

interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

function openRouterClient(config: AiSourceConfig, apiKey: string): AiClient {
  async function chat(body: Record<string, unknown>): Promise<any> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), OPENROUTER_TIMEOUT_MS)
    let res: Response
    try {
      res = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Title': 'Sales Prospecting Agent',
        },
        body: JSON.stringify({ model: config.model, ...body }),
        signal: controller.signal,
      })
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') {
        throw new AiError(
          `OpenRouter did not respond within ${OPENROUTER_TIMEOUT_MS / 1000} seconds. Reduce the result count or choose a faster model.`
        )
      }
      throw new AiError(
        `Could not connect to OpenRouter: ${e instanceof Error ? e.message : 'unknown error'}`
      )
    } finally {
      clearTimeout(timer)
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      if (res.status === 401 || res.status === 403) {
        throw new AiError(
          'The OpenRouter key was rejected. Update the key under Data Sources.'
        )
      }
      if (res.status === 402) {
        throw new AiError('Your OpenRouter balance is insufficient. Add credits to your account.')
      }
      if (res.status === 429) {
        throw new AiError('OpenRouter rate limit reached. Try again in a few minutes.')
      }
      throw new AiError(
        `OpenRouter request failed (${res.status}). ${detail.slice(0, 200) || 'Check the model name.'}`
      )
    }

    // 200 + boş/HTML gövde olabiliyor (upstream timeout). Ham SyntaxError kullanıcıya
    // "Unexpected end of JSON input" olarak sızmasın diye burada yakalanıyor.
    const text = await res.text()
    if (!text.trim()) {
      throw new AiError(
        'OpenRouter returned an empty response (likely a model timeout). Reduce the result count and try again.'
      )
    }
    try {
      return JSON.parse(text)
    } catch {
      throw new AiError(
        `OpenRouter returned an unexpected response: ${text.slice(0, 120).replace(/\s+/g, ' ')}`
      )
    }
  }

  return {
    provider: 'openrouter',
    model: config.model,
    async run<T>(opts: AiRunOptions): Promise<T> {
      const useWebSearch = opts.webSearch !== false && config.webSearch
      const messages: ChatMessage[] = [
        { role: 'system', content: opts.system },
        { role: 'user', content: opts.user },
      ]

      // OpenRouter'da web araması Anthropic'teki gibi bir araç değil, prompt'a sonuç
      // enjekte eden bir eklenti. tool_choice ile araç aynı turda zorlanırsa model
      // arama sonuçlarını okuyamadan yanıt veriyor ve boş liste dönüyor (ölçüldü).
      // Bu yüzden önce serbest metin araştırması, sonra yapılandırma yapılıyor.
      if (useWebSearch) {
        const research = await chat({
          max_tokens: opts.maxTokens ?? 16000,
          messages,
          plugins: [{ id: 'web', max_results: 10 }],
        })
        const prose = research?.choices?.[0]?.message?.content
        if (!prose || !String(prose).trim()) {
          throw new AiError(
            'Web search returned no results. Check the city/district spelling or try again in a few minutes.'
          )
        }
        messages.push({ role: 'assistant', content: String(prose) })
        messages.push({
          role: 'user',
          content: `Structure the research above using the "${opts.tool.name}" tool. Do not add or fabricate businesses; use only the information above. Leave missing fields as empty strings.`,
        })
      }

      const data = await chat({
        max_tokens: opts.maxTokens ?? 16000,
        messages,
        tools: [
          {
            type: 'function',
            function: {
              name: opts.tool.name,
              description: opts.tool.description,
              parameters: opts.tool.schema,
              // Anthropic yolundaki strict:true ile eşitlensin; şema zaten
              // additionalProperties:false + tam required listesi taşıyor.
              strict: true,
            },
          },
        ],
        tool_choice: { type: 'function', function: { name: opts.tool.name } },
      })

      const choice = data?.choices?.[0]
      const args = choice?.message?.tool_calls?.[0]?.function?.arguments
      if (!args) {
        if (choice?.finish_reason === 'length') {
          throw new AiError(
            'The response exceeded the token limit. Reduce the result count and try again.'
          )
        }
        throw new AiError(
          'The model did not return a response in the expected format. Make sure the selected model supports tool calling.'
        )
      }
      try {
        return (typeof args === 'string' ? JSON.parse(args) : args) as T
      } catch {
        // Kesilmiş araç argümanı = token sınırı; ham JSON hatası göstermek yerine ne yapacağını söyle.
        throw new AiError(
          choice?.finish_reason === 'length'
            ? 'The response was truncated due to the token limit. Reduce the result count and try again.'
            : 'The model returned invalid JSON. Please try again.'
        )
      }
    },
  }
}
