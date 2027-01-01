import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { z } from 'zod';
import { type EnvConfig, validateEnv } from '../../common/config/env.schema';
import { SecretsService } from '../../common/config/secrets';
import {
  DEFAULT_ANTHROPIC_MAX_TOKENS,
  LlmClientError,
  LlmClientService,
  createLlmClient,
  createLlmProviderAdapter,
  redactProviderMessage,
} from './index';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function getHeader(init: RequestInit | undefined, name: string): string | undefined {
  if (!init?.headers) return undefined;
  const headers = new Headers(init.headers);
  return headers.get(name) ?? undefined;
}

describe('Provider-agnostic LLM client (T047)', () => {
  it('calls OpenAI chat completions and normalizes response and usage', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        id: 'chatcmpl-123',
        model: 'gpt-4o-mini',
        choices: [
          {
            message: { role: 'assistant', content: 'expect(sum(1, 2)).toBe(3);' },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 18, completion_tokens: 12, total_tokens: 30 },
      }),
    );

    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'sk-openai-secret-key',
      fetchImpl: fetchMock,
    });

    const result = await client.complete({
      systemPrompt: 'Generate concise Vitest assertions.',
      messages: [{ role: 'user', content: 'Write an assertion for sum(1, 2).' }],
      temperature: 0.2,
      maxTokens: 256,
      stopSequences: ['END'],
      responseFormat: 'json',
      metadata: { organizationId: 'org-alpha' },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://api.openai.com/v1/chat/completions');
    expect(getHeader(init, 'authorization')).toBe('Bearer sk-openai-secret-key');

    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody).toEqual({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'Generate concise Vitest assertions.' },
        { role: 'user', content: 'Write an assertion for sum(1, 2).' },
      ],
      temperature: 0.2,
      max_tokens: 256,
      stop: ['END'],
      response_format: { type: 'json_object' },
    });

    expect(result).toMatchObject({
      provider: 'openai',
      model: 'gpt-4o-mini',
      content: 'expect(sum(1, 2)).toBe(3);',
      finishReason: 'stop',
      usage: { promptTokens: 18, completionTokens: 12, totalTokens: 30 },
      rawId: 'chatcmpl-123',
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('calls Anthropic messages API with separated system prompt and headers', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        id: 'msg_01',
        model: 'claude-3-5-sonnet-latest',
        content: [
          { type: 'text', text: 'Part 1 ' },
          { type: 'text', text: 'Part 2' },
        ],
        stop_reason: 'end_turn',
        usage: { input_tokens: 22, output_tokens: 14 },
      }),
    );

    const client = createLlmClient({
      provider: 'anthropic',
      apiKey: 'sk-ant-secret-key',
      fetchImpl: fetchMock,
    });

    const result = await client.complete({
      systemPrompt: 'System header',
      messages: [
        { role: 'system', content: 'Inline system rule' },
        { role: 'user', content: 'Generate pytest case' },
      ],
      responseFormat: 'json',
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://api.anthropic.com/v1/messages');
    expect(getHeader(init, 'x-api-key')).toBe('sk-ant-secret-key');
    expect(getHeader(init, 'anthropic-version')).toBe('2023-06-01');

    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.max_tokens).toBe(DEFAULT_ANTHROPIC_MAX_TOKENS);
    expect(sentBody.system).toContain('System header');
    expect(sentBody.system).toContain('Inline system rule');
    expect(sentBody.system).toContain('JSON');
    expect(sentBody.messages).toEqual([{ role: 'user', content: 'Generate pytest case' }]);

    expect(result).toMatchObject({
      provider: 'anthropic',
      content: 'Part 1 Part 2',
      finishReason: 'stop',
      usage: { promptTokens: 22, completionTokens: 14, totalTokens: 36 },
      rawId: 'msg_01',
    });
  });

  it('calls Google Gemini generateContent with header API key and role mapping', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        responseId: 'resp-g-1',
        modelVersion: 'gemini-2.0-flash',
        candidates: [
          {
            content: { parts: [{ text: 'assert True' }] },
            finishReason: 'SAFETY',
          },
        ],
        usageMetadata: {
          promptTokenCount: 15,
          candidatesTokenCount: 5,
          totalTokenCount: 20,
        },
      }),
    );

    const client = createLlmClient({
      provider: 'google',
      apiKey: 'AIzaTestSecretKeyValue123456',
      fetchImpl: fetchMock,
    });

    const result = await client.complete({
      systemPrompt: 'Be deterministic',
      messages: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi' },
        { role: 'user', content: 'Write test' },
      ],
      temperature: 0,
      maxTokens: 128,
      responseFormat: 'json',
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
    );
    expect(String(url)).not.toContain('AIzaTestSecretKeyValue123456');
    expect(getHeader(init, 'x-goog-api-key')).toBe('AIzaTestSecretKeyValue123456');

    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.systemInstruction).toEqual({ parts: [{ text: 'Be deterministic' }] });
    expect(sentBody.contents).toEqual([
      { role: 'user', parts: [{ text: 'Hello' }] },
      { role: 'model', parts: [{ text: 'Hi' }] },
      { role: 'user', parts: [{ text: 'Write test' }] },
    ]);
    expect(sentBody.generationConfig).toEqual({
      temperature: 0,
      maxOutputTokens: 128,
      responseMimeType: 'application/json',
    });

    expect(result).toMatchObject({
      provider: 'google',
      content: 'assert True',
      finishReason: 'content_filter',
      usage: { promptTokens: 15, completionTokens: 5, totalTokens: 20 },
      rawId: 'resp-g-1',
    });
  });

  it('supports custom OpenAI-compatible endpoints without requiring an API key', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 },
      }),
    );

    const client = createLlmClient({
      provider: 'custom',
      baseUrl: 'http://localhost:11434/v1/',
      model: 'qwen2.5-coder:7b',
      fetchImpl: fetchMock,
    });

    expect(client.isConfigured()).toBe(true);
    const result = await client.complete({
      messages: [{ role: 'user', content: 'ping' }],
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('http://localhost:11434/v1/chat/completions');
    expect(getHeader(init, 'authorization')).toBeUndefined();
    expect(result.model).toBe('qwen2.5-coder:7b');
    expect(result.content).toBe('ok');

    expect(() => createLlmProviderAdapter({ provider: 'custom' })).toThrow(LlmClientError);
  });

  it('retries retryable HTTP 429 and 503 errors and redacts secrets in errors', async () => {
    const secret = 'sk-super-secret-value-9999';
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: `Rate limited for ${secret}` } }, 429, {
          'retry-after': '0',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: 'recovered' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
        }),
      );

    const client = createLlmClient({
      provider: 'openai',
      apiKey: secret,
      maxRetries: 2,
      retryBaseDelayMs: 0,
      fetchImpl: fetchMock,
    });

    const recovered = await client.complete({
      messages: [{ role: 'user', content: 'retry me' }],
    });
    expect(recovered.content).toBe('recovered');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const authFailMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        jsonResponse({ error: { message: `Invalid key ${secret}` } }, 401),
      );
    await expect(
      client.complete({ messages: [{ role: 'user', content: 'hello' }] }, { fetchImpl: authFailMock }),
    ).rejects.toMatchObject({
      name: 'LlmClientError',
      code: 'AUTHENTICATION_ERROR',
      statusCode: 401,
      retryable: false,
    });
    expect(authFailMock).toHaveBeenCalledTimes(1);

    try {
      await client.complete(
        { messages: [{ role: 'user', content: 'hello' }] },
        { fetchImpl: authFailMock },
      );
    } catch (err) {
      expect(err).toBeInstanceOf(LlmClientError);
      expect((err as Error).message).not.toContain(secret);
      expect((err as Error).message).toContain('[REDACTED]');
    }

    expect(redactProviderMessage('Bearer tok123 and sk-abcdefghijk')).toBe(
      'Bearer [REDACTED] and [REDACTED]',
    );
  });

  it('handles timeout, caller abort, non-JSON bodies, and missing choices', async () => {
    const slowFetch = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    });

    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'sk-test-timeout',
      timeoutMs: 20,
      maxRetries: 0,
      fetchImpl: slowFetch,
    });

    await expect(
      client.complete({ messages: [{ role: 'user', content: 'slow' }] }),
    ).rejects.toMatchObject({
      code: 'TIMEOUT',
      retryable: false,
    });

    const abortController = new AbortController();
    abortController.abort();
    await expect(
      client.complete({
        messages: [{ role: 'user', content: 'cancelled' }],
        signal: abortController.signal,
      }),
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: false,
    });

    const badJsonFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('not-json', { status: 200 }));
    await expect(
      client.complete(
        { messages: [{ role: 'user', content: 'bad' }] },
        { fetchImpl: badJsonFetch },
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    const emptyChoicesFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ choices: [] }));
    await expect(
      client.complete(
        { messages: [{ role: 'user', content: 'empty' }] },
        { fetchImpl: emptyChoicesFetch },
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('validates requests and supports structured JSON responses with Zod', async () => {
    const client = createLlmClient({
      provider: 'openai',
      apiKey: 'sk-json-test',
    });

    await expect(client.complete({ messages: [] })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(
      client.complete({ messages: [{ role: 'user', content: 'hi' }], temperature: 3 }),
    ).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    await expect(
      client.complete({ messages: [{ role: 'user', content: 'hi' }], maxTokens: 0 }),
    ).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });

    const fencedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        choices: [
          {
            message: {
              content: '```json\n{"title":"adds numbers","assertions":["expect(1+1).toBe(2)"]}\n```',
            },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      }),
    );

    const schema = z.object({
      title: z.string(),
      assertions: z.array(z.string()).min(1),
    });

    const parsed = await client.completeJson(
      { messages: [{ role: 'user', content: 'Return test JSON' }] },
      schema,
      { fetchImpl: fencedFetch },
    );
    expect(parsed.data).toEqual({
      title: 'adds numbers',
      assertions: ['expect(1+1).toBe(2)'],
    });

    const badSchemaFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        choices: [{ message: { content: '{"title": 123}' }, finish_reason: 'stop' }],
      }),
    );
    await expect(
      client.completeJson(
        { messages: [{ role: 'user', content: 'Return test JSON' }] },
        schema,
        { fetchImpl: badSchemaFetch },
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('tracks usage per tenant and per provider without leaking across organizations', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      if (String(url).includes('anthropic')) {
        return jsonResponse({
          content: [{ type: 'text', text: 'claude ok' }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 30, output_tokens: 20 },
        });
      }
      return jsonResponse({
        choices: [{ message: { content: 'openai ok' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });
    });

    const client = createLlmClient({ fetchImpl: fetchMock });

    await client.complete(
      {
        messages: [{ role: 'user', content: 'a' }],
        metadata: { organizationId: 'org-a' },
      },
      { provider: 'openai', apiKey: 'sk-a' },
    );
    await client.complete(
      {
        messages: [{ role: 'user', content: 'b' }],
        metadata: { organizationId: 'org-b' },
      },
      { provider: 'anthropic', apiKey: 'sk-ant-b' },
    );

    const overall = client.getUsageSummary();
    expect(overall.totalRequests).toBe(2);
    expect(overall.totalTokens).toBe(65);
    expect(overall.byProvider.openai?.totalTokens).toBe(15);
    expect(overall.byProvider.anthropic?.totalTokens).toBe(50);

    const orgA = client.getUsageSummary('org-a');
    expect(orgA.totalRequests).toBe(1);
    expect(orgA.totalTokens).toBe(15);
    expect(orgA.byProvider.openai?.totalTokens).toBe(15);
    expect(orgA.byProvider.anthropic).toBeUndefined();
    expect(Object.keys(orgA.byOrganization)).toEqual(['org-a']);

    client.resetUsage();
    expect(client.getUsageSummary().totalRequests).toBe(0);
  });

  it('integrates cleanly with NestJS ConfigService and SecretsService without exposing secrets', async () => {
    const env = validateEnv({
      DATABASE_URL: 'postgresql://teatpilot:teatpilot@localhost:5432/teatpilot',
      REDIS_URL: 'redis://localhost:6379',
      SESSION_SECRET: 'a-very-secure-session-secret-with-at-least-32-chars',
      LLM_PROVIDER: 'anthropic',
      LLM_API_KEY: 'sk-ant-config-secret',
      LLM_MODEL: 'claude-3-5-sonnet-20241022',
      LLM_TIMEOUT_MS: '15000',
      LLM_MAX_RETRIES: '1',
    });

    const configService = {
      get: (key: keyof EnvConfig) => env[key],
    } as unknown as ConfigService<EnvConfig, true>;
    const secretsService = new SecretsService(configService);

    const moduleRef = await Test.createTestingModule({
      providers: [
        LlmClientService,
        { provide: ConfigService, useValue: configService },
        { provide: SecretsService, useValue: secretsService },
      ],
    }).compile();

    const service = moduleRef.get(LlmClientService);
    expect(service.isConfigured()).toBe(true);
    const status = service.getStatus();
    expect(status).toEqual({
      configured: true,
      provider: 'anthropic',
      model: 'claude-3-5-sonnet-20241022',
      baseUrl: 'https://api.anthropic.com/v1',
      hasApiKey: true,
      timeoutMs: 15000,
      maxRetries: 1,
    });
    expect(JSON.stringify(status)).not.toContain('sk-ant-config-secret');

    const unconfigured = createLlmClient();
    expect(unconfigured.isConfigured()).toBe(false);
    expect(unconfigured.getStatus().configured).toBe(false);
    await expect(
      unconfigured.complete({ messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toMatchObject({
      code: 'NOT_CONFIGURED',
    });
  });
});
