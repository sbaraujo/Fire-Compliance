/**
 * AI Provider Abstraction Layer (Phase 0 Architecture Contract — Ready for Phase 3+).
 *
 * Security & Governance Rules:
 * 1. Secret API keys MUST NEVER be bundled or stored in frontend code.
 * 2. External providers are invoked exclusively through server-side proxy routes (`/api/ai/*`).
 * 3. Every normative response must separate: (a) Official Normative Source, (b) AI Interpretation,
 *    (c) Deterministic Mathematical Calculation Result, and (d) Professional Engineer Review.
 * 4. The AI must NEVER invent legal citations, fabricate math outputs, or certify compliance.
 */

export type AIProviderKind = 'gemini-proxy' | 'openai-compatible-proxy' | 'local-ollama' | 'disabled-offline';

export interface NormativeCitation {
  documentRef: string;
  jurisdiction: string;
  edition: string;
  articleOrItem: string;
  page?: string;
  validityStatus: 'VIGENTE' | 'REVOGADA' | 'EM_REVISAO' | 'CONFIRMAR';
  evidenceExcerpt: string;
  confidence: 'ALTA' | 'MEDIA' | 'BAIXA' | 'INSUFICIENTE';
}

export interface AIQueryRequest {
  organizationId: string;
  module: 'REGULATORY_AI' | 'BUILDING_AUDIT_AI' | 'ASSISTANT' | 'REPORT_SUMMARY';
  prompt: string;
  jurisdictionUf?: string;
  attachedContextIds?: string[];
  locale: 'pt-BR' | 'pt-PT' | 'es' | 'en';
}

export interface AIQueryResponse {
  provider: AIProviderKind;
  modelName: string;
  normativeInformation: string;
  aiInterpretation: string;
  citations: NormativeCitation[];
  limitations: string;
  requiresProfessionalValidation: true;
  tokenUsage?: { inputTokens: number; outputTokens: number };
  generatedAt: string;
}

export interface AIProviderAdapter {
  readonly kind: AIProviderKind;
  readonly isAvailableOffline: boolean;
  healthCheck(): Promise<{ available: boolean; reason?: string }>;
  query(request: AIQueryRequest): Promise<AIQueryResponse>;
}

export class OfflinePlaceholderProvider implements AIProviderAdapter {
  readonly kind: AIProviderKind = 'disabled-offline';
  readonly isAvailableOffline = true;

  async healthCheck(): Promise<{ available: boolean; reason?: string }> {
    return {
      available: false,
      reason: 'Módulos de IA (Regulatory AI e Assistant) planejados para a Fase 3+ conforme cronograma.',
    };
  }

  async query(_request: AIQueryRequest): Promise<AIQueryResponse> {
    return {
      provider: this.kind,
      modelName: 'none',
      normativeInformation: 'Nenhuma fonte normativa indexada na Fase 1 (Fundação).',
      aiInterpretation: 'Consultas RAG à legislação estadual e ABNT serão ativadas na Fase 3 (Regulatory AI).',
      citations: [],
      limitations: 'Informação precisa de confirmação direta na legislação oficial vigente do Corpo de Bombeiros da UF.',
      requiresProfessionalValidation: true,
      generatedAt: new Date().toISOString(),
    };
  }
}
