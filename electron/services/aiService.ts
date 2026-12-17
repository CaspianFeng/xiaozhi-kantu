import sharp from 'sharp';
import { AiProviderConfig, resolveProviderForRequest } from './configService';

export interface AiVisionRequest {
  provider: AiProviderConfig;
  imageDataUrl: string;
  prompt: string;
}

export interface AiTextChatRequest {
  provider: AiProviderConfig;
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
}

export interface AiImageEditRequest {
  provider: AiProviderConfig;
  imageDataUrl: string;
  maskDataUrl?: string;
  prompt: string;
  size?: string;
}

const DEFAULT_TIMEOUT_MS = 90_000;

async function fetchJsonSafe(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<{ ok: boolean; status: number; json: any; rawText: string }> {
  const resp = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const rawText = await resp.text();
  let json: any = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {
    json = null;
  }
  return { ok: resp.ok, status: resp.status, json, rawText };
}

function extractApiError(status: number, json: any, rawText: string, fallback: string): string {
  const msg = json?.error?.message || json?.message || json?.detail;
  if (msg) return String(msg);
  if (rawText) {
    const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (snippet) return `${fallback} (${status}): ${snippet}`;
  }
  return `${fallback} (${status})`;
}

function stripDataUrlPrefix(dataUrl: string): { mime: string; base64: string } {
  const match = dataUrl.match(/^data:(image\/[\w+.-]+);base64,(.+)$/);
  if (match) {
    return { mime: match[1], base64: match[2] };
  }
  return { mime: 'image/png', base64: dataUrl };
}

async function prepareImageBase64(
  dataUrl: string,
  maxDim = 1536,
  exactDims?: { width: number; height: number }
): Promise<{ mime: string; base64: string; buffer: Buffer; width: number; height: number }> {
  const { base64 } = stripDataUrlPrefix(dataUrl);
  const rawBuf = Buffer.from(base64, 'base64');
  const meta = await sharp(rawBuf).metadata();
  let pipeline = sharp(rawBuf).ensureAlpha();

  if (exactDims) {
    pipeline = pipeline.resize(exactDims.width, exactDims.height, { fit: 'fill' });
  } else if ((meta.width || 0) > maxDim || (meta.height || 0) > maxDim) {
    pipeline = pipeline.resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true });
  }
  const { data: pngBuf, info } = await pipeline.png().toBuffer({ resolveWithObject: true });
  return {
    mime: 'image/png',
    base64: pngBuf.toString('base64'),
    buffer: pngBuf,
    width: info.width,
    height: info.height,
  };
}

export async function runAiTextChat(req: AiTextChatRequest): Promise<{ text: string; model: string }> {
  const provider = resolveProviderForRequest(req.provider);
  const { systemPrompt, userPrompt } = req;
  if (!provider.baseUrl) {
    throw new Error('请先在 AI 配置中填写 API 地址 (Base URL)');
  }
  if (provider.type !== 'custom-http' && !provider.apiKey) {
    throw new Error('请先在 AI 配置中填写 API Key');
  }

  const baseUrl = provider.baseUrl.replace(/\/+$/, '');

  if (provider.type === 'gemini') {
    const model = provider.visionModel || 'gemini-2.5-flash';
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
    const combinedPrompt = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
    const { ok, status, json, rawText } = await fetchJsonSafe(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: combinedPrompt }] }],
        ...(req.jsonMode ? { generationConfig: { responseMimeType: 'application/json' } } : {}),
      }),
    });
    if (!ok) {
      throw new Error(extractApiError(status, json, rawText, 'Gemini API 请求失败'));
    }
    const parts = json?.candidates?.[0]?.content?.parts || [];
    const text = parts
      .map((p: any) => p.text)
      .filter(Boolean)
      .join('\n')
      .trim();
    return { text, model };
  }

  // OpenAI / DeepSeek compatible pure text chat completion
  const model = provider.visionModel || 'deepseek-chat';
  const url = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (provider.apiKey) headers['Authorization'] = `Bearer ${provider.apiKey}`;

  const messages: Array<{ role: string; content: string }> = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: userPrompt });

  const body: any = { model, messages, max_tokens: 4096 };
  if (req.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const { ok, status, json, rawText } = await fetchJsonSafe(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!ok) {
    throw new Error(extractApiError(status, json, rawText, 'API 请求失败'));
  }
  const text = json?.choices?.[0]?.message?.content || '';
  return { text: typeof text === 'string' ? text : JSON.stringify(text), model };
}

export async function runAiVision(req: AiVisionRequest): Promise<{ text: string; model: string }> {
  const provider = resolveProviderForRequest(req.provider);
  const { prompt } = req;
  if (!provider.baseUrl) {
    throw new Error('请先在 AI 配置中填写 API 地址 (Base URL)');
  }
  if (provider.type !== 'custom-http' && !provider.apiKey) {
    throw new Error('请先在 AI 配置中填写 API Key');
  }

  const prepared = await prepareImageBase64(req.imageDataUrl, 1600);
  const baseUrl = provider.baseUrl.replace(/\/+$/, '');

  if (provider.type === 'gemini') {
    const model = provider.visionModel || 'gemini-2.5-flash';
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
    const { ok, status, json, rawText } = await fetchJsonSafe(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: prepared.mime,
                  data: prepared.base64,
                },
              },
            ],
          },
        ],
      }),
    });
    if (!ok) {
      throw new Error(extractApiError(status, json, rawText, 'Gemini API 请求失败'));
    }
    const parts = json?.candidates?.[0]?.content?.parts || [];
    const text = parts
      .map((p: any) => p.text)
      .filter(Boolean)
      .join('\n')
      .trim();
    return { text: text || '(模型未返回文本内容)', model };
  }

  // OpenAI-compatible Vision Chat Completion
  const model = provider.visionModel || 'gpt-4o-mini';
  const url = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (provider.apiKey) headers['Authorization'] = `Bearer ${provider.apiKey}`;

  const { ok, status, json, rawText } = await fetchJsonSafe(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: {
                url: `data:${prepared.mime};base64,${prepared.base64}`,
              },
            },
          ],
        },
      ],
      max_tokens: 2048,
    }),
  });

  if (!ok) {
    throw new Error(extractApiError(status, json, rawText, 'API 请求失败'));
  }
  const text = json?.choices?.[0]?.message?.content || '';
  return { text: typeof text === 'string' ? text : JSON.stringify(text), model };
}

export async function runAiImageEdit(
  req: AiImageEditRequest
): Promise<{ imageDataUrl: string; message?: string; model: string }> {
  const provider = resolveProviderForRequest(req.provider);
  const { prompt } = req;
  if (!provider.baseUrl) {
    throw new Error('请先在 AI 配置中填写 API 地址 (Base URL)');
  }
  if (provider.type !== 'custom-http' && !provider.apiKey) {
    throw new Error('请先在 AI 配置中填写 API Key');
  }

  const prepared = await prepareImageBase64(req.imageDataUrl, 1024);
  const baseUrl = provider.baseUrl.replace(/\/+$/, '');

  // 1. Google Gemini native image editing
  if (provider.type === 'gemini') {
    const model = provider.imageEditModel || 'gemini-2.5-flash-image';
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
    const parts: any[] = [
      {
        text: req.maskDataUrl
          ? `Edit the first image according to the user's request, focusing on the highlighted mask area shown in the second image. Instruction: ${prompt}`
          : prompt,
      },
      { inlineData: { mimeType: prepared.mime, data: prepared.base64 } },
    ];
    if (req.maskDataUrl) {
      const maskPrep = await prepareImageBase64(req.maskDataUrl, 1024, {
        width: prepared.width,
        height: prepared.height,
      });
      parts.push({ inlineData: { mimeType: maskPrep.mime, data: maskPrep.base64 } });
    }

    const { ok, status, json, rawText } = await fetchJsonSafe(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
          },
        }),
      },
      120_000
    );

    if (!ok) {
      throw new Error(extractApiError(status, json, rawText, 'Gemini 修图 API 请求失败'));
    }
    const respParts = json?.candidates?.[0]?.content?.parts || [];
    const imgPart = respParts.find((p: any) => p.inlineData?.data);
    const textPart = respParts
      .map((p: any) => p.text)
      .filter(Boolean)
      .join('\n');

    if (!imgPart) {
      throw new Error(textPart || 'Gemini 模型未返回图片数据，请检查模型是否支持图像生成 (如 gemini-2.5-flash-image)。');
    }

    const mime = imgPart.inlineData.mimeType || 'image/png';
    return {
      imageDataUrl: `data:${mime};base64,${imgPart.inlineData.data}`,
      message: textPart || 'AI 图像编辑已完成',
      model,
    };
  }

  // 2. Custom HTTP / Stable Diffusion WebUI img2img
  if (provider.type === 'custom-http') {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (provider.apiKey) headers['Authorization'] = `Bearer ${provider.apiKey}`;

    const body: Record<string, any> = {
      prompt,
      init_images: [prepared.base64],
      denoising_strength: 0.65,
      steps: 25,
    };
    if (req.maskDataUrl) {
      const maskPrep = await prepareImageBase64(req.maskDataUrl, 1024, {
        width: prepared.width,
        height: prepared.height,
      });
      body.mask = maskPrep.base64;
    }

    const { ok, status, json, rawText } = await fetchJsonSafe(
      baseUrl,
      { method: 'POST', headers, body: JSON.stringify(body) },
      120_000
    );
    if (!ok) {
      throw new Error(extractApiError(status, json, rawText, '自定义接口请求失败'));
    }
    const outB64 = json?.images?.[0] || json?.image || json?.data?.[0]?.b64_json;
    if (!outB64) {
      throw new Error('自定义接口未返回 images[0] 或 b64_json 字段');
    }
    const imageDataUrl = outB64.startsWith('data:') ? outB64 : `data:image/png;base64,${outB64}`;
    return { imageDataUrl, message: '自定义 AI 接口处理完成', model: provider.imageEditModel || 'custom' };
  }

  // 3. OpenAI Compatible `/v1/images/edits` (strict RGBA PNG + exact matching mask dimensions!)
  const model = provider.imageEditModel || 'gpt-image-1';
  const url = baseUrl.endsWith('/images/edits') ? baseUrl : `${baseUrl}/images/edits`;

  const form = new FormData();
  form.append('model', model);
  form.append('prompt', prompt);
  form.append('n', '1');
  if (req.size) form.append('size', req.size);
  form.append('image', new Blob([new Uint8Array(prepared.buffer)], { type: 'image/png' }), 'image.png');

  if (req.maskDataUrl) {
    const maskPrep = await prepareImageBase64(req.maskDataUrl, 1024, {
      width: prepared.width,
      height: prepared.height,
    });
    form.append('mask', new Blob([new Uint8Array(maskPrep.buffer)], { type: 'image/png' }), 'mask.png');
  }

  const { ok, status, json, rawText } = await fetchJsonSafe(
    url,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${provider.apiKey}` },
      body: form,
    },
    120_000
  );

  if (!ok) {
    throw new Error(extractApiError(status, json, rawText, '图像编辑 API 请求失败'));
  }

  const item = json?.data?.[0];
  if (item?.b64_json) {
    return {
      imageDataUrl: `data:image/png;base64,${item.b64_json}`,
      message: item.revised_prompt || 'AI 修图已完成',
      model,
    };
  }
  if (item?.url) {
    const imgResp = await fetch(item.url, { signal: AbortSignal.timeout(60_000) });
    if (!imgResp.ok) {
      throw new Error(`下载 AI 生成图片失败 (HTTP ${imgResp.status})`);
    }
    const arrBuf = await imgResp.arrayBuffer();
    const b64 = Buffer.from(arrBuf).toString('base64');
    return {
      imageDataUrl: `data:image/png;base64,${b64}`,
      message: item.revised_prompt || 'AI 修图已完成',
      model,
    };
  }

  throw new Error('API 返回数据中未包含图片 (b64_json 或 url)');
}
