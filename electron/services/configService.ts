import { app, safeStorage } from 'electron';
import fs from 'fs';
import path from 'path';

export interface AiProviderConfig {
  id: string;
  name: string;
  type: 'openai-compatible' | 'gemini' | 'custom-http';
  baseUrl: string;
  apiKey: string;
  visionModel: string;
  imageEditModel: string;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  canvasBg: 'dark' | 'light' | 'checker';
  wheelMode: 'zoom' | 'switch';
  zoomStep: number;
  showFilmstrip: boolean;
  slideshowInterval: number;
  confirmDelete: boolean;
  sortBy: 'name' | 'mtime' | 'size' | 'ext';
  sortOrder: 'asc' | 'desc';
  alwaysOnTop: boolean;
  ocrLanguage: 'auto' | 'zh-Hans-CN' | 'en-US';
  activeAiProviderId: string;
  aiProviders: AiProviderConfig[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  canvasBg: 'dark',
  wheelMode: 'zoom',
  zoomStep: 1.15,
  showFilmstrip: true,
  slideshowInterval: 3000,
  confirmDelete: true,
  sortBy: 'name',
  sortOrder: 'asc',
  alwaysOnTop: false,
  ocrLanguage: 'zh-Hans-CN',
  activeAiProviderId: 'openai',
  aiProviders: [
    {
      id: 'openai',
      name: 'OpenAI / 兼容接口 (OneAPI / 中转)',
      type: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      visionModel: 'gpt-4o-mini',
      imageEditModel: 'gpt-image-1',
    },
    {
      id: 'deepseek',
      name: 'DeepSeek (深度求索)',
      type: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      visionModel: 'deepseek-chat',
      imageEditModel: 'deepseek-chat',
    },
    {
      id: 'gemini',
      name: 'Google Gemini (原生修图 & 识图)',
      type: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: '',
      visionModel: 'gemini-2.5-flash',
      imageEditModel: 'gemini-2.5-flash-image',
    },
    {
      id: 'dashscope',
      name: '阿里通义千问 / 硅基流动 (兼容模式)',
      type: 'openai-compatible',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      apiKey: '',
      visionModel: 'qwen-vl-max',
      imageEditModel: 'wanx2.1-imageedit',
    },
    {
      id: 'custom',
      name: '自定义 HTTP / 本地 Stable Diffusion / ComfyUI',
      type: 'custom-http',
      baseUrl: 'http://127.0.0.1:7860/sdapi/v1/img2img',
      apiKey: '',
      visionModel: 'llava',
      imageEditModel: 'sd-img2img',
    },
  ],
};

const ENC_PREFIX = 'enc_dpapi:';
const MASK_PREFIX = '••••••••';

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'kantu-pro-settings.json');
}

function encryptSecret(plain: string): string {
  if (!plain) return '';
  if (plain.startsWith(ENC_PREFIX)) return plain;
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return ENC_PREFIX + safeStorage.encryptString(plain).toString('base64');
    }
  } catch {
    // Fallback if safeStorage unavailable before app ready
  }
  return plain;
}

function decryptSecret(stored: string): string {
  if (!stored) return '';
  if (stored.startsWith(ENC_PREFIX)) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(stored.slice(ENC_PREFIX.length), 'base64'));
      }
    } catch {
      return '';
    }
  }
  return stored;
}

function maskSecret(plain: string): string {
  if (!plain) return '';
  if (plain.startsWith(MASK_PREFIX)) return plain;
  const tail = plain.length > 4 ? plain.slice(-4) : '';
  return `${MASK_PREFIX}${tail}`;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

/**
 * Loads settings with decrypted raw API keys (MAIN PROCESS ONLY — never send directly to renderer!)
 */
export function loadSettingsRaw(): AppSettings {
  try {
    const filePath = getConfigPath();
    if (!fs.existsSync(filePath)) {
      return { ...DEFAULT_SETTINGS, aiProviders: DEFAULT_SETTINGS.aiProviders.map((p) => ({ ...p })) };
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    let mergedProviders: AiProviderConfig[];
    if (Array.isArray(parsed.aiProviders) && parsed.aiProviders.length > 0) {
      mergedProviders = parsed.aiProviders.map((p) => ({
        ...p,
        apiKey: decryptSecret(p.apiKey || ''),
      }));
      const existingIds = new Set(mergedProviders.map((p) => p.id));
      for (const preset of DEFAULT_SETTINGS.aiProviders) {
        if (!existingIds.has(preset.id)) {
          mergedProviders.push({ ...preset });
        }
      }
    } else {
      mergedProviders = DEFAULT_SETTINGS.aiProviders.map((p) => ({ ...p }));
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      aiProviders: mergedProviders,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, aiProviders: DEFAULT_SETTINGS.aiProviders.map((p) => ({ ...p })) };
  }
}

/**
 * Loads settings safe for renderer IPC (API keys are masked, never plaintext!)
 */
export function loadSettings(): AppSettings {
  const raw = loadSettingsRaw();
  return {
    ...raw,
    aiProviders: raw.aiProviders.map((p) => ({
      ...p,
      apiKey: maskSecret(p.apiKey),
    })),
  };
}

/**
 * Resolves the real decrypted API key in main process for an AI request
 */
export function resolveProviderForRequest(provider: AiProviderConfig): AiProviderConfig {
  if (!provider.apiKey || provider.apiKey.startsWith(MASK_PREFIX)) {
    const raw = loadSettingsRaw();
    const saved = raw.aiProviders.find((p) => p.id === provider.id);
    return {
      ...provider,
      apiKey: saved?.apiKey || '',
    };
  }
  return provider;
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const currentRaw = loadSettingsRaw();
  let nextProviders = currentRaw.aiProviders;

  if (Array.isArray(partial.aiProviders)) {
    const oldById = new Map(currentRaw.aiProviders.map((p) => [p.id, p]));
    nextProviders = partial.aiProviders.map((p) => {
      // Preserve existing secret if renderer sent back masked placeholder unchanged
      if (p.apiKey && p.apiKey.startsWith(MASK_PREFIX)) {
        return { ...p, apiKey: oldById.get(p.id)?.apiKey || '' };
      }
      return { ...p };
    });
  }

  const nextRaw: AppSettings = {
    ...currentRaw,
    ...partial,
    aiProviders: nextProviders,
  };

  // Encrypt all API keys with Windows DPAPI before writing to disk
  const diskPayload: AppSettings = {
    ...nextRaw,
    aiProviders: nextRaw.aiProviders.map((p) => ({
      ...p,
      apiKey: encryptSecret(p.apiKey),
    })),
  };

  atomicWriteJson(getConfigPath(), diskPayload);

  return {
    ...nextRaw,
    aiProviders: nextRaw.aiProviders.map((p) => ({
      ...p,
      apiKey: maskSecret(p.apiKey),
    })),
  };
}
