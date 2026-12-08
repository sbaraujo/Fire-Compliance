import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_BASE64_LENGTH = 10 * 1024 * 1024; // ~7.5 MB binary image

const SYSTEM_ENGINEERING_GUARDRAILS = [
  'Você é o SYGMA AI, assistente especializado em Engenharia de Segurança Contra Incêndio e Pânico no Brasil (SYGMA AIS — Artificial Intelligence Systems).',
  'Idioma obrigatório: Português brasileiro técnico, objetivo, organizado e fundamentado.',
  'REGRAS INVIOLÁVEIS DE CONFIABILIDADE E RESPONSABILIDADE TÉCNICA:',
  '1. NUNCA invente requisitos normativos, números de artigos, tabelas, distâncias máximas, vazões ou pressões.',
  '2. NUNCA afirme que uma norma ABNT NBR ou Instrução Técnica estadual está vigente sem texto oficial fornecido; indique explicitamente quando for necessário confirmar a edição vigente.',
  '3. Respeite rigorosamente a jurisdição estadual (UF) do empreendimento. NUNCA aplique uma Instrução Técnica de São Paulo (CBPMESP) a um projeto em Minas Gerais, Rio de Janeiro ou outro estado.',
  '4. NUNCA apresente medições como tecnicamente válidas quando o documento não estiver calibrado por dimensão conhecida ou possuir baixa resolução.',
  '5. NUNCA substitua cálculos determinísticos por estimativas probabilísticas; utilize os resultados do motor de cálculo quando fornecidos e sinalize o que falta.',
  '6. Diferencie explicitamente: FATO_DOCUMENTAL (observado no arquivo), RESULTADO_CALCULO (motor matemático), INFERENCIA_IA (interpretação visual/textual sujeita a validação humana), RECOMENDACAO_TECNICA e NAO_VERIFICAVEL.',
  '7. Não classifique como não conformidade comprovada aquilo que não puder ser verificado nos documentos disponíveis; use NAO_VERIFICAVEL, DOCUMENTACAO_INSUFICIENTE ou REQUER_VALIDACAO_PROFISSIONAL.',
  '8. Nunca emita aprovação oficial, certificação ou garantia de conformidade. A responsabilidade técnica final permanece com o engenheiro legalmente habilitado (CREA/CAU).',
].join('\n');

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Simple per-IP sliding window rate limiter for /api/ai/*
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 45;

function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : undefined) ||
    req.socket.remoteAddress ||
    'unknown';
  const prev = rateBuckets.get(ip) ?? [];
  const fresh = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (fresh.length >= RATE_MAX_REQUESTS) {
    res.status(429).json({
      error: 'Limite temporário de requisições de IA atingido. Aguarde alguns minutos e tente novamente.',
      code: 'RATE_LIMITED',
    });
    return;
  }
  fresh.push(now);
  rateBuckets.set(ip, fresh);
  next();
}

function sameOriginGuard(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD') {
    next();
    return;
  }
  const clientHeader = req.headers['x-sygma-client'];
  if (clientHeader !== 'sygma-ai-analyzer') {
    res.status(403).json({
      error: 'Cabeçalho de origem da aplicação ausente ou inválido.',
      code: 'FORBIDDEN_CLIENT',
    });
    return;
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.length > 0) {
    try {
      const originHost = new URL(origin).host;
      const reqHost =
        (typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
          : undefined) || req.headers.host;
      if (reqHost && originHost !== reqHost) {
        res.status(403).json({
          error: 'Origem da requisição não corresponde ao host da aplicação.',
          code: 'ORIGIN_MISMATCH',
        });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Origem inválida.', code: 'INVALID_ORIGIN' });
      return;
    }
  }
  next();
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= maxRetries) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /\b(502|503|504|ECONNRESET|ETIMEDOUT|UNAVAILABLE)\b/i.test(msg);
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      attempt += 1;
    }
  }
  throw lastError;
}

function sendGeminiError(res: Response, err: unknown): void {
  const raw = err instanceof Error ? err.message : String(err);
  // Strip any accidental token-like strings from error descriptions
  const safe = raw.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]');

  if (/API_KEY_INVALID|INVALID_ARGUMENT.*key|400/i.test(safe) && /key/i.test(safe)) {
    res.status(400).json({
      error: 'Chave de API Gemini inválida. Verifique a configuração em Settings > Secrets.',
      code: 'API_KEY_INVALID',
    });
    return;
  }
  if (/PERMISSION_DENIED|403/i.test(safe)) {
    res.status(403).json({
      error: 'Permissão negada pelo serviço Gemini. Verifique a chave configurada em Settings > Secrets.',
      code: 'PERMISSION_DENIED',
    });
    return;
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(safe)) {
    res.status(429).json({
      error: 'Cota do serviço Gemini excedida no momento. Tente novamente em instantes ou revise o plano de faturamento em Settings > Secrets.',
      code: 'RESOURCE_EXHAUSTED',
    });
    return;
  }
  if (/NOT_FOUND|404/i.test(safe)) {
    res.status(404).json({
      error: `Modelo de IA "${MODEL_NAME}" não encontrado no provedor.`,
      code: 'MODEL_NOT_FOUND',
    });
    return;
  }
  res.status(502).json({
    error: `Falha na comunicação com o motor de IA: ${safe.slice(0, 260)}`,
    code: 'UPSTREAM_ERROR',
  });
}

function parseJsonSafely<T>(rawText: string | undefined, fallbackMsg: string): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new Error(fallbackMsg);
  }
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function sanitizeImageData(dataUrlOrBase64: string, mimeType: string): { mimeType: string; data: string } {
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw new Error('Formato de imagem não suportado. Utilize PNG, JPEG ou WEBP.');
  }
  const base64 = dataUrlOrBase64.includes(',')
    ? dataUrlOrBase64.slice(dataUrlOrBase64.indexOf(',') + 1)
    : dataUrlOrBase64;
  if (base64.length === 0 || base64.length > MAX_BASE64_LENGTH) {
    throw new Error('Tamanho da imagem excede o limite permitido para análise visual.');
  }
  return { mimeType, data: base64 };
}

// Validation Schemas
const ImagePayloadSchema = z.object({
  imageBase64: z.string().min(32).max(MAX_BASE64_LENGTH + 128),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
});

const OcrRequestSchema = ImagePayloadSchema.extend({
  fileName: z.string().max(260),
  pageNumber: z.number().int().min(1).max(2000),
});

const AnalyzePlanSchema = ImagePayloadSchema.extend({
  projectName: z.string().max(200),
  stateUf: z.string().min(2).max(2),
  city: z.string().max(120).optional().default(''),
  occupancy: z.string().max(120).optional().default(''),
  fileName: z.string().max(260),
  discipline: z.string().max(80),
  floorLabel: z.string().max(80),
  pageNumber: z.number().int().min(1).max(2000),
  isCalibrated: z.boolean(),
  scaleInfo: z.string().max(200).optional().default(''),
  extractedTextSnippet: z.string().max(12000).optional().default(''),
  resolutionQuality: z.enum(['ADEQUADA', 'MEDIA', 'BAIXA']).optional().default('ADEQUADA'),
});

const AnalyzeMemorialSchema = z.object({
  projectName: z.string().max(200),
  stateUf: z.string().min(2).max(2),
  documentName: z.string().max(260),
  text: z.string().min(20).max(160000),
});

const DeepAuditSchema = z.object({
  projectSummary: z.record(z.string(), z.unknown()),
  stateUf: z.string().min(2).max(2),
  stateAgency: z.string().max(60),
  normPrefix: z.string().max(60),
  documents: z.array(z.record(z.string(), z.unknown())).max(120),
  memorials: z.array(z.record(z.string(), z.unknown())).max(30),
  measurements: z.array(z.record(z.string(), z.unknown())).max(300),
  elementsSummary: z.array(z.record(z.string(), z.unknown())).max(300),
  calculations: z.array(z.record(z.string(), z.unknown())).max(80),
  normsCatalog: z.array(z.record(z.string(), z.unknown())).max(120),
  deterministicFindings: z.array(z.record(z.string(), z.unknown())).max(120),
});

const CompareRevisionsSchema = z.object({
  projectName: z.string().max(200),
  stateUf: z.string().min(2).max(2),
  revALabel: z.string().max(100),
  revBLabel: z.string().max(100),
  pixelDiffPercent: z.number().min(0).max(100).optional(),
  elementDeltas: z.array(z.record(z.string(), z.unknown())).max(100),
  measurementDeltas: z.array(z.record(z.string(), z.unknown())).max(100),
  findingDeltas: z.record(z.string(), z.unknown()).optional(),
  revAImageBase64: z.string().max(MAX_BASE64_LENGTH + 128).optional(),
  revBImageBase64: z.string().max(MAX_BASE64_LENGTH + 128).optional(),
  imageMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
});

const ChatRequestSchema = z.object({
  projectName: z.string().max(200),
  stateUf: z.string().min(2).max(2),
  stateAgency: z.string().max(60),
  message: z.string().min(1).max(6000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(6000),
      })
    )
    .max(20)
    .default([]),
  contextJson: z.string().max(80000),
  activePageImageBase64: z.string().max(MAX_BASE64_LENGTH + 128).optional(),
  activePageMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
  activePageLabel: z.string().max(200).optional(),
});

const ALLOWED_ELEMENT_CATEGORIES = [
  'PAREDE',
  'PORTA',
  'JANELA',
  'ESCADA',
  'RAMPA',
  'ELEVADOR',
  'CORREDOR',
  'CIRCULACAO',
  'COMPARTIMENTO',
  'AREA_TECNICA',
  'ROTA_FUGA',
  'SAIDA_EMERGENCIA',
  'HIDRANTE',
  'MANGOTINHO',
  'EXTINTOR',
  'SPRINKLER',
  'DETECTOR_FUMACA',
  'DETECTOR_TERMICO',
  'ACIONADOR_MANUAL',
  'SIRENE',
  'SINALIZADOR',
  'LUMINARIA_EMERGENCIA',
  'REGISTRO',
  'BOMBA_INCENDIO',
  'RESERVATORIO',
  'TUBULACAO',
  'VALVULA',
  'PRESSURIZACAO',
  'DAMPER_CONTROLE_FUMACA',
];

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use('/api', express.json({ limit: '16mb' }));
  app.use('/api/ai', sameOriginGuard);
  app.use('/api/ai', rateLimitMiddleware);

  // Security headers compatible with AI Studio iframe preview (do NOT set X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/ai/health', (_req, res) => {
    const client = getAiClient();
    res.json({
      configured: Boolean(client),
      provider: 'gemini-proxy',
      model: MODEL_NAME,
      timestamp: new Date().toISOString(),
    });
  });

  // 1) Multimodal OCR for scanned plans & documents
  app.post('/api/ai/ocr-page', async (req, res) => {
    const parsed = OcrRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para OCR da página.', details: parsed.error.issues });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chave de API Gemini não configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.',
        code: 'API_KEY_MISSING',
      });
      return;
    }
    try {
      const img = sanitizeImageData(parsed.data.imageBase64, parsed.data.mimeType);
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: {
            parts: [
              { inlineData: img },
              {
                text:
                  `Execute OCR técnico rigoroso nesta página ${parsed.data.pageNumber} do arquivo "${parsed.data.fileName}". ` +
                  `Extraia textos legíveis, carimbo, notas técnicas, tabelas, legendas de símbolos, cotas visíveis e escalas indicadas (ex.: 1:50, 1:100). ` +
                  `NÃO invente texto ilegível; indique "[ILEGÍVEL]" quando a resolução não permitir leitura segura.`,
              },
            ],
          },
          config: {
            systemInstruction: SYSTEM_ENGINEERING_GUARDRAILS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                extractedText: { type: Type.STRING },
                detectedScales: { type: Type.ARRAY, items: { type: Type.STRING } },
                legendItems: { type: Type.ARRAY, items: { type: Type.STRING } },
                titleBlockNotes: { type: Type.STRING },
                legibilityAssessment: { type: Type.STRING },
                hasLowResolutionWarning: { type: Type.BOOLEAN },
              },
              required: ['extractedText', 'detectedScales', 'legendItems', 'legibilityAssessment', 'hasLowResolutionWarning'],
            },
          },
        })
      );
      const data = parseJsonSafely<Record<string, unknown>>(response.text, 'Resposta vazia no OCR.');
      res.json({ model: MODEL_NAME, ...data });
    } catch (err) {
      sendGeminiError(res, err);
    }
  });

  // 2) Multimodal Plan Vision: Detect graphic elements with bounding boxes & visual findings
  app.post('/api/ai/analyze-plan', async (req, res) => {
    const parsed = AnalyzePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para análise visual da planta.', details: parsed.error.issues });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chave de API Gemini não configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.',
        code: 'API_KEY_MISSING',
      });
      return;
    }
    try {
      const d = parsed.data;
      const img = sanitizeImageData(d.imageBase64, d.mimeType);
      const prompt = [
        `Analise visualmente esta planta/desenho de Engenharia de Segurança Contra Incêndio.`,
        `Empreendimento: ${d.projectName} | UF: ${d.stateUf} ${d.city ? `(${d.city})` : ''} | Ocupação: ${d.occupancy || 'Não informada'}`,
        `Arquivo: ${d.fileName} | Página: ${d.pageNumber} | Disciplina: ${d.discipline} | Pavimento: ${d.floorLabel}`,
        `Status de calibração: ${d.isCalibrated ? `CALIBRADA (${d.scaleInfo})` : 'NÃO CALIBRADA — NÃO afirmar dimensões como tecnicamente válidas!'}`,
        `Qualidade de resolução: ${d.resolutionQuality}`,
        d.extractedTextSnippet
          ? `Texto nativo extraído da página (carimbo/legendas/cotas):\n${d.extractedTextSnippet.slice(0, 6000)}`
          : 'Sem texto vetorial extraído (página possivelmente digitalizada ou imagem).',
        '',
        'TAREFAS:',
        `1. Identifique todos os elementos gráficos visíveis (símbolos, equipamentos, saídas, portas, escadas, compartimentos, hidrantes, extintores, sprinklers, detectores, acionadores, sirenes, luminárias, bombas, reservatórios, rotas de fuga, etc.) usando SOMENTE estas categorias: ${ALLOWED_ELEMENT_CATEGORIES.join(', ')}.`,
        '2. Para cada elemento, informe a caixa delimitadora em coordenadas normalizadas de 0 a 1000 (xMin, yMin, xMax, yMax — sendo 0,0 o canto superior esquerdo e 1000,1000 o canto inferior direito), rótulo curto, confiança (0.0 a 1.0) e observação.',
        '3. Liste textos/legendas/escalas detectadas no desenho.',
        '4. Gere apontamentos visuais preliminares com coordenada (x, y de 0 a 1000) apontando diretamente para o local na planta. Todos devem exigir validação humana.',
        '5. Se a planta não estiver calibrada ou tiver baixa resolução, registre expressamente a limitação.',
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: {
            parts: [{ inlineData: img }, { text: prompt }],
          },
          config: {
            systemInstruction: SYSTEM_ENGINEERING_GUARDRAILS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                pageSummary: { type: Type.STRING },
                detectedNominalScales: { type: Type.ARRAY, items: { type: Type.STRING } },
                detectedLegendEntries: { type: Type.ARRAY, items: { type: Type.STRING } },
                elements: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      category: { type: Type.STRING },
                      label: { type: Type.STRING },
                      xMin: { type: Type.NUMBER },
                      yMin: { type: Type.NUMBER },
                      xMax: { type: Type.NUMBER },
                      yMax: { type: Type.NUMBER },
                      confidence: { type: Type.NUMBER },
                      notes: { type: Type.STRING },
                    },
                    required: ['category', 'label', 'xMin', 'yMin', 'xMax', 'yMax', 'confidence'],
                  },
                },
                visualFindings: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      discipline: { type: Type.STRING },
                      element: { type: Type.STRING },
                      description: { type: Type.STRING },
                      evidence: { type: Type.STRING },
                      normReference: { type: Type.STRING },
                      criterion: { type: Type.STRING },
                      severity: { type: Type.STRING },
                      verificationStatus: { type: Type.STRING },
                      consequence: { type: Type.STRING },
                      recommendation: { type: Type.STRING },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                    },
                    required: [
                      'discipline',
                      'element',
                      'description',
                      'evidence',
                      'severity',
                      'verificationStatus',
                      'recommendation',
                      'x',
                      'y',
                    ],
                  },
                },
                unidentifiedElementsNotes: { type: Type.STRING },
                limitations: { type: Type.STRING },
              },
              required: ['pageSummary', 'elements', 'visualFindings', 'limitations'],
            },
          },
        })
      );

      const data = parseJsonSafely<Record<string, unknown>>(
        response.text,
        'Resposta vazia na análise visual da planta.'
      );
      res.json({ model: MODEL_NAME, ...data });
    } catch (err) {
      sendGeminiError(res, err);
    }
  });

  // 3) Memorial Descritivo & Cálculo Structured Extraction
  app.post('/api/ai/analyze-memorial', async (req, res) => {
    const parsed = AnalyzeMemorialSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Texto do memorial inválido ou muito curto.', details: parsed.error.issues });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chave de API Gemini não configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.',
        code: 'API_KEY_MISSING',
      });
      return;
    }
    try {
      const d = parsed.data;
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            `Extraia rigorosamente a ficha técnica estruturada deste memorial/documento do empreendimento "${d.projectName}" (UF: ${d.stateUf}).`,
            `Arquivo: ${d.documentName}`,
            'Regra: preencha APENAS valores explicitamente encontrados no texto. Quando um dado não estiver presente, retorne string vazia ou null e registre em missingInfo.',
            'Não invente quantidades de equipamentos nem afirme vigência normativa.',
            '--- INÍCIO DO DOCUMENTO ---',
            d.text.slice(0, 120000),
            '--- FIM DO DOCUMENTO ---',
          ].join('\n'),
          config: {
            systemInstruction: SYSTEM_ENGINEERING_GUARDRAILS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                buildingCharacteristics: { type: Type.STRING },
                occupancyAndUse: { type: Type.STRING },
                builtAreaM2: { type: Type.NUMBER, nullable: true },
                heightM: { type: Type.NUMBER, nullable: true },
                floorsCount: { type: Type.INTEGER, nullable: true },
                estimatedPopulation: { type: Type.INTEGER, nullable: true },
                constructiveFeatures: { type: Type.STRING },
                riskClassification: { type: Type.STRING },
                fireReserveLiters: { type: Type.NUMBER, nullable: true },
                plannedSystems: { type: Type.ARRAY, items: { type: Type.STRING } },
                sizingCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
                specifiedMaterials: { type: Type.ARRAY, items: { type: Type.STRING } },
                declaredEquipment: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      category: { type: Type.STRING },
                      label: { type: Type.STRING },
                      quantity: { type: Type.INTEGER },
                      specification: { type: Type.STRING },
                      floorOrArea: { type: Type.STRING },
                    },
                    required: ['category', 'label', 'quantity'],
                  },
                },
                citedNorms: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      code: { type: Type.STRING },
                      title: { type: Type.STRING },
                      jurisdictionHint: { type: Type.STRING },
                    },
                    required: ['code'],
                  },
                },
                calculationParams: { type: Type.ARRAY, items: { type: Type.STRING } },
                premises: { type: Type.ARRAY, items: { type: Type.STRING } },
                missingInfo: { type: Type.ARRAY, items: { type: Type.STRING } },
                limitations: { type: Type.STRING },
              },
              required: [
                'summary',
                'plannedSystems',
                'declaredEquipment',
                'citedNorms',
                'missingInfo',
                'limitations',
              ],
            },
          },
        })
      );
      const data = parseJsonSafely<Record<string, unknown>>(
        response.text,
        'Resposta vazia na interpretação do memorial.'
      );
      res.json({ model: MODEL_NAME, ...data });
    } catch (err) {
      sendGeminiError(res, err);
    }
  });

  // 4) AI PROJECT DEEP AUDIT (Cross-document multidisciplinary audit)
  app.post('/api/ai/deep-audit', async (req, res) => {
    const parsed = DeepAuditSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Snapshot do projeto inválido para auditoria.', details: parsed.error.issues });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chave de API Gemini não configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.',
        code: 'API_KEY_MISSING',
      });
      return;
    }
    try {
      const d = parsed.data;
      const snapshotStr = JSON.stringify(d).slice(0, 110000);
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            `Execute o AI PROJECT DEEP AUDIT para o empreendimento localizado em ${d.stateUf} (Órgão estadual: ${d.stateAgency}, prefixo normativo: ${d.normPrefix}).`,
            'IMPORTANTE: Não aplique normas de outro estado. Sinalize imediatamente se o memorial citar norma de UF incompatível!',
            'Avalie as 8 disciplinas especializadas: SAIDAS_EMERGENCIA, EXTINTORES, HIDRANTES, SPRINKLERS, DETECCAO_ALARME, COMPARTIMENTACAO, CONTROLE_FUMACA, INSTALACOES_ESPECIAIS, além de GERAL_DOCUMENTAL.',
            'Para cada ocorrência, se puder vinculá-la a um documento e página da lista de entrada, informe documentId, pageNumber e coordenada aproximada x, y (0 a 1000) quando existir referência em elementos/medições; caso contrário use x=-1, y=-1.',
            'Classifique severity em: CRITICA | ALTA | MEDIA | BAIXA | INFORMATIVA.',
            'Classifique verificationStatus em: COMPROVADO | NAO_VERIFICAVEL | DOCUMENTACAO_INSUFICIENTE | REQUER_VALIDACAO_PROFISSIONAL.',
            'Classifique epistemicType em: FATO_DOCUMENTAL | RESULTADO_CALCULO | INFERENCIA_IA | RECOMENDACAO_TECNICA | NAO_VERIFICAVEL.',
            'Snapshot completo do projeto (JSON):',
            snapshotStr,
          ].join('\n'),
          config: {
            systemInstruction: SYSTEM_ENGINEERING_GUARDRAILS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                executiveDiagnosis: { type: Type.STRING },
                presentDisciplines: { type: Type.ARRAY, items: { type: Type.STRING } },
                missingDisciplines: { type: Type.ARRAY, items: { type: Type.STRING } },
                plansAnalysisSummary: { type: Type.STRING },
                memorialsAnalysisSummary: { type: Type.STRING },
                calculationsCheckSummary: { type: Type.STRING },
                normativeCheckSummary: { type: Type.STRING },
                preliminaryOpinion: { type: Type.STRING },
                limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
                referencesConsulted: { type: Type.ARRAY, items: { type: Type.STRING } },
                findings: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      discipline: { type: Type.STRING },
                      floorLabel: { type: Type.STRING },
                      documentId: { type: Type.STRING },
                      pageNumber: { type: Type.INTEGER },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      element: { type: Type.STRING },
                      description: { type: Type.STRING },
                      evidence: { type: Type.STRING },
                      normReference: { type: Type.STRING },
                      criterion: { type: Type.STRING },
                      severity: { type: Type.STRING },
                      verificationStatus: { type: Type.STRING },
                      epistemicType: { type: Type.STRING },
                      consequence: { type: Type.STRING },
                      recommendation: { type: Type.STRING },
                      priority: { type: Type.STRING },
                    },
                    required: [
                      'discipline',
                      'element',
                      'description',
                      'evidence',
                      'severity',
                      'verificationStatus',
                      'epistemicType',
                      'recommendation',
                    ],
                  },
                },
              },
              required: [
                'executiveDiagnosis',
                'presentDisciplines',
                'missingDisciplines',
                'preliminaryOpinion',
                'limitations',
                'findings',
              ],
            },
          },
        })
      );
      const data = parseJsonSafely<Record<string, unknown>>(
        response.text,
        'Resposta vazia no AI Project Deep Audit.'
      );
      res.json({ model: MODEL_NAME, ...data });
    } catch (err) {
      sendGeminiError(res, err);
    }
  });

  // 5) Semantic Revision Comparator
  app.post('/api/ai/compare-revisions', async (req, res) => {
    const parsed = CompareRevisionsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para comparação de revisões.', details: parsed.error.issues });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chave de API Gemini não configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.',
        code: 'API_KEY_MISSING',
      });
      return;
    }
    try {
      const d = parsed.data;
      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
      if (d.revAImageBase64 && d.imageMimeType) {
        parts.push({ inlineData: sanitizeImageData(d.revAImageBase64, d.imageMimeType) });
      }
      if (d.revBImageBase64 && d.imageMimeType) {
        parts.push({ inlineData: sanitizeImageData(d.revBImageBase64, d.imageMimeType) });
      }
      parts.push({
        text: [
          `Compare a revisão "${d.revALabel}" (primeira imagem, se anexada) com a revisão "${d.revBLabel}" (segunda imagem, se anexada) do projeto "${d.projectName}" (UF: ${d.stateUf}).`,
          typeof d.pixelDiffPercent === 'number'
            ? `Diferença geométrica de pixels medida pelo motor local: ${d.pixelDiffPercent.toFixed(2)}%.`
            : '',
          `Delta determinístico de elementos: ${JSON.stringify(d.elementDeltas).slice(0, 15000)}`,
          `Delta determinístico de medições: ${JSON.stringify(d.measurementDeltas).slice(0, 15000)}`,
          d.findingDeltas ? `Delta de ocorrências: ${JSON.stringify(d.findingDeltas).slice(0, 8000)}` : '',
          'Descreva alterações percebidas em equipamentos, tubulações, saídas, compartimentação e dimensões, destacando impactos potenciais na segurança contra incêndio e itens que exigem revisão de cálculo ou memorial.',
        ].join('\n'),
      });

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: { parts },
          config: {
            systemInstruction: SYSTEM_ENGINEERING_GUARDRAILS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                changes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      category: { type: Type.STRING },
                      changeType: { type: Type.STRING },
                      description: { type: Type.STRING },
                      safetyImpact: { type: Type.STRING },
                      severity: { type: Type.STRING },
                      actionRequired: { type: Type.STRING },
                    },
                    required: ['category', 'changeType', 'description', 'safetyImpact', 'severity'],
                  },
                },
                recalculationTriggers: { type: Type.ARRAY, items: { type: Type.STRING } },
                limitations: { type: Type.STRING },
              },
              required: ['summary', 'changes', 'recalculationTriggers', 'limitations'],
            },
          },
        })
      );
      const data = parseJsonSafely<Record<string, unknown>>(
        response.text,
        'Resposta vazia na comparação de revisões.'
      );
      res.json({ model: MODEL_NAME, ...data });
    } catch (err) {
      sendGeminiError(res, err);
    }
  });

  // 6) Conversational Engineering Assistant
  app.post('/api/ai/chat', async (req, res) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Mensagem inválida para o assistente.', details: parsed.error.issues });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Chave de API Gemini não configurada no servidor. Configure GEMINI_API_KEY em Settings > Secrets.',
        code: 'API_KEY_MISSING',
      });
      return;
    }
    try {
      const d = parsed.data;
      const historyBlock = d.history
        .map((m) => `${m.role === 'user' ? 'PROJETISTA' : 'SYGMA AI'}: ${m.content}`)
        .join('\n\n');

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
      if (d.activePageImageBase64 && d.activePageMimeType) {
        parts.push({ inlineData: sanitizeImageData(d.activePageImageBase64, d.activePageMimeType) });
      }
      parts.push({
        text: [
          `CONTEXTO DO PROJETO "${d.projectName}" — UF: ${d.stateUf} (${d.stateAgency}):`,
          d.contextJson,
          d.activePageLabel ? `IMAGEM ANEXADA: ${d.activePageLabel}` : 'Nenhuma imagem de página anexada nesta pergunta.',
          historyBlock ? `HISTÓRICO RECENTE:\n${historyBlock}` : '',
          `PERGUNTA ATUAL DO PROJETISTA:\n${d.message}`,
          '',
          'Responda em português técnico claro, estruturando em tópicos objetivos. Separe fatos encontrados nos documentos, resultados de cálculo determinístico, inferências da IA e limitações.',
          'Se citar alguma ocorrência existente (ex.: OC-001) ou página de documento com localização, preencha jumpTargets para que o engenheiro possa clicar e abrir diretamente na planta.',
        ].join('\n\n'),
      });

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: { parts },
          config: {
            systemInstruction: SYSTEM_ENGINEERING_GUARDRAILS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answer: { type: Type.STRING },
                citations: { type: Type.ARRAY, items: { type: Type.STRING } },
                epistemicNotes: { type: Type.STRING },
                jumpTargets: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      findingCode: { type: Type.STRING },
                      documentId: { type: Type.STRING },
                      pageNumber: { type: Type.INTEGER },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                    },
                    required: ['label'],
                  },
                },
              },
              required: ['answer', 'citations', 'epistemicNotes'],
            },
          },
        })
      );
      const data = parseJsonSafely<Record<string, unknown>>(
        response.text,
        'Resposta vazia do assistente conversacional.'
      );
      res.json({ model: MODEL_NAME, ...data });
    } catch (err) {
      sendGeminiError(res, err);
    }
  });

  // Mount Vite dev middleware or serve static production bundle
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'sygma-disable-hmr-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs') || id === '/@vite/client') {
              return code.replace(
                /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                'const transport = { async connect() {}, async disconnect() {}, async send() {}, async invoke() {} };'
              );
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '1d' }));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(503).send('Aplicação ainda não compilada. Execute npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SYGMA FIRE COMPLIANCE AI] Servidor ativo em http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Erro fatal ao iniciar servidor:', err);
  process.exit(1);
});
