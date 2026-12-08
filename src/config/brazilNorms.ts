/**
 * Reference catalog of the 27 Brazilian Federative Units (26 States + DF),
 * their Military Fire Departments, and general license nomenclature.
 *
 * IMPORTANT NORMATIVE DISCLAIMER:
 * Each state maintains its own Fire Safety Code, Decrees, and Technical Instructions (IT / NT / NPT / IN / COSCIP).
 * Nomenclature and validity criteria below are structural catalog references only and MUST ALWAYS be verified
 * against the official state publication currently in force before issuing any professional report.
 */

export interface StateFireJurisdiction {
  uf: string;
  name: string;
  region: 'Norte' | 'Nordeste' | 'Centro-Oeste' | 'Sudeste' | 'Sul';
  agency: string;
  normPrefix: string;
  typicalLicenseTerms: string;
}

export const BRAZIL_STATES: readonly StateFireJurisdiction[] = [
  { uf: 'AC', name: 'Acre', region: 'Norte', agency: 'CBMAC', normPrefix: 'IT / COSCIP', typicalLicenseTerms: 'AVCB / CLCB / Certificado de Vistoria (confirmar edição vigente)' },
  { uf: 'AL', name: 'Alagoas', region: 'Nordeste', agency: 'CBMAL', normPrefix: 'IT / COSCIP', typicalLicenseTerms: 'AVCB / AR / Certificado de Aprovação (confirmar edição vigente)' },
  { uf: 'AM', name: 'Amazonas', region: 'Norte', agency: 'CBMAM', normPrefix: 'IT / Lei Estadual', typicalLicenseTerms: 'AVCB / CLCB (confirmar edição vigente)' },
  { uf: 'AP', name: 'Amapá', region: 'Norte', agency: 'CBMAP', normPrefix: 'NT / COSCIP', typicalLicenseTerms: 'Certificado de Vistoria / AVCB (confirmar edição vigente)' },
  { uf: 'BA', name: 'Bahia', region: 'Nordeste', agency: 'CBMBA', normPrefix: 'IT', typicalLicenseTerms: 'AVCB / CLCB (confirmar edição vigente)' },
  { uf: 'CE', name: 'Ceará', region: 'Nordeste', agency: 'CBMCE', normPrefix: 'NT', typicalLicenseTerms: 'Certificado de Conformidade (CC) (confirmar edição vigente)' },
  { uf: 'DF', name: 'Distrito Federal', region: 'Centro-Oeste', agency: 'CBMDF', normPrefix: 'NT', typicalLicenseTerms: 'Certificado de Licenciamento / Laudo de Vistoria (confirmar edição vigente)' },
  { uf: 'ES', name: 'Espírito Santo', region: 'Sudeste', agency: 'CBMES', normPrefix: 'NT', typicalLicenseTerms: 'ALCB (Alvará de Licença do Corpo de Bombeiros)' },
  { uf: 'GO', name: 'Goiás', region: 'Centro-Oeste', agency: 'CBMGO', normPrefix: 'NT', typicalLicenseTerms: 'CERCON (Certificado de Conformidade)' },
  { uf: 'MA', name: 'Maranhão', region: 'Nordeste', agency: 'CBMMA', normPrefix: 'NT', typicalLicenseTerms: 'Certificado de Aprovação (CA) (confirmar edição vigente)' },
  { uf: 'MG', name: 'Minas Gerais', region: 'Sudeste', agency: 'CBMMG', normPrefix: 'IT', typicalLicenseTerms: 'AVCB / CLCB (conforme Decreto e ITs vigentes)' },
  { uf: 'MS', name: 'Mato Grosso do Sul', region: 'Centro-Oeste', agency: 'CBMMS', normPrefix: 'NT', typicalLicenseTerms: 'CVCBM / Certificado de Vistoria (confirmar edição vigente)' },
  { uf: 'MT', name: 'Mato Grosso', region: 'Centro-Oeste', agency: 'CBMMT', normPrefix: 'NTCB', typicalLicenseTerms: 'AVCB / ASCIP (confirmar edição vigente)' },
  { uf: 'PA', name: 'Pará', region: 'Norte', agency: 'CBMPA', normPrefix: 'IT', typicalLicenseTerms: 'AVCB / Alvará de Vistoria (confirmar edição vigente)' },
  { uf: 'PB', name: 'Paraíba', region: 'Nordeste', agency: 'CBMPB', normPrefix: 'NT', typicalLicenseTerms: 'Certificado de Aprovação / CA (confirmar edição vigente)' },
  { uf: 'PE', name: 'Pernambuco', region: 'Nordeste', agency: 'CBMPE', normPrefix: 'COSCIP / NT', typicalLicenseTerms: 'AVCB / AR (Atestado de Regularidade)' },
  { uf: 'PI', name: 'Piauí', region: 'Nordeste', agency: 'CBMEPI', normPrefix: 'COSCIP / NT', typicalLicenseTerms: 'Atestado de Regularidade (AR) (confirmar edição vigente)' },
  { uf: 'PR', name: 'Paraná', region: 'Sul', agency: 'CBMPR', normPrefix: 'NPT', typicalLicenseTerms: 'CVCB / CLCB (Certificado de Vistoria / Licenciamento)' },
  { uf: 'RJ', name: 'Rio de Janeiro', region: 'Sudeste', agency: 'CBMERJ', normPrefix: 'NT / COSCIP', typicalLicenseTerms: 'CA / CAA / Certificado de Aprovação (confirmar edição vigente)' },
  { uf: 'RN', name: 'Rio Grande do Norte', region: 'Nordeste', agency: 'CBMRN', normPrefix: 'IT', typicalLicenseTerms: 'AVCB / CLCB (confirmar edição vigente)' },
  { uf: 'RO', name: 'Rondônia', region: 'Norte', agency: 'CBMRO', normPrefix: 'IT', typicalLicenseTerms: 'AVCB / Certificado de Conformidade (confirmar edição vigente)' },
  { uf: 'RR', name: 'Roraima', region: 'Norte', agency: 'CBMRR', normPrefix: 'NT', typicalLicenseTerms: 'AVCB / Certificado de Vistoria (confirmar edição vigente)' },
  { uf: 'RS', name: 'Rio Grande do Sul', region: 'Sul', agency: 'CBMRS', normPrefix: 'RT', typicalLicenseTerms: 'APPCI / CLCB (Alvará de Prevenção e Proteção Contra Incêndio)' },
  { uf: 'SC', name: 'Santa Catarina', region: 'Sul', agency: 'CBMSC', normPrefix: 'IN', typicalLicenseTerms: 'Atestado de Habite-se / Funcionamento (conforme IN vigente)' },
  { uf: 'SE', name: 'Sergipe', region: 'Nordeste', agency: 'CBMSE', normPrefix: 'IT', typicalLicenseTerms: 'Atestado de Regularidade (AR) (confirmar edição vigente)' },
  { uf: 'SP', name: 'São Paulo', region: 'Sudeste', agency: 'CBPMESP', normPrefix: 'IT', typicalLicenseTerms: 'AVCB / CLCB / TA (conforme Decreto Estadual vigente)' },
  { uf: 'TO', name: 'Tocantins', region: 'Norte', agency: 'CBMTO', normPrefix: 'NT', typicalLicenseTerms: 'Certificado de Conformidade / AVCB (confirmar edição vigente)' },
] as const;

export const UF_CODES = BRAZIL_STATES.map((s) => s.uf) as [string, ...string[]];

/**
 * General structural occupancy grouping widely adopted in Brazilian fire safety regulations.
 * Specific division codes and thresholds vary by state decree and MUST be confirmed locally.
 */
export interface OccupancyGroupRef {
  code: string;
  label: string;
  examples: string;
}

export const OCCUPANCY_GROUPS: readonly OccupancyGroupRef[] = [
  { code: 'A', label: 'A — Residencial', examples: 'Habitações unifamiliares, multifamiliares, coletivas' },
  { code: 'B', label: 'B — Serviço de Hospedagem', examples: 'Hotéis, pousadas, apart-hotéis, motéis' },
  { code: 'C', label: 'C — Comercial', examples: 'Varejo, galerias, centros comerciais, shopping centers' },
  { code: 'D', label: 'D — Serviço Profissional', examples: 'Escritórios, agências, laboratórios, clínicas sem internação' },
  { code: 'E', label: 'E — Educacional e Cultura Física', examples: 'Escolas, universidades, academias, creches' },
  { code: 'F', label: 'F — Local de Reunião de Público', examples: 'Auditórios, teatros, templos, restaurantes, clubes, estádios' },
  { code: 'G', label: 'G — Serviço Automotivo e Assemelhados', examples: 'Garagens, estacionamentos, oficinas, postos de serviço' },
  { code: 'H', label: 'H — Serviço de Saúde e Institucional', examples: 'Hospitais, prontos-socorros, asilos, quartéis' },
  { code: 'I', label: 'I — Industrial', examples: 'Fábricas, manufaturas, plantas industriais (baixa/média/alta carga)' },
  { code: 'J', label: 'J — Depósito', examples: 'Armazéns, centros de distribuição, galpões logísticos' },
  { code: 'L', label: 'L — Explosivos', examples: 'Comércio, indústria ou depósito de fogos/explosivos' },
  { code: 'M', label: 'M — Especial', examples: 'Túneis, parques de tanques, subestações, pátios de contêineres' },
] as const;

export const DOCUMENT_STATUS_OPTIONS = [
  { value: 'NAO_INFORMADO', label: 'Não informado / Em levantamento' },
  { value: 'REGULARIZADO', label: 'Regularizado (documento vigente)' },
  { value: 'EM_ADEQUACAO', label: 'Em adequação / Projeto em trâmite' },
  { value: 'VENCENDO', label: 'Atenção — Próximo do vencimento' },
  { value: 'VENCIDO', label: 'Documento vencido / Pendente' },
  { value: 'ISENTO_CONFIRMAR', label: 'Possível dispensa (confirmar no CBM estadual)' },
] as const;

export const NORMATIVE_HIERARCHY_NOTE =
  'A hierarquia normativa no Brasil exige a observância prioritária da legislação federal e estadual vigente (Corpo de Bombeiros da UF). Normas ABNT NBR complementam requisitos técnicos quando referenciadas; referências internacionais (NFPA, EN, FM Global) não substituem exigências legais brasileiras.';
