export type LocaleCode = 'pt-BR' | 'pt-PT' | 'es' | 'en';

export const LOCALE_OPTIONS: ReadonlyArray<{ code: LocaleCode; label: string; short: string }> = [
  { code: 'pt-BR', label: 'Português (Brasil)', short: 'PT-BR' },
  { code: 'pt-PT', label: 'Português (Portugal)', short: 'PT-PT' },
  { code: 'es', label: 'Español', short: 'ES' },
  { code: 'en', label: 'English', short: 'EN' },
];

export interface TranslationDictionary {
  nav: {
    groupActive: string;
    groupGovernance: string;
    dashboard: string;
    drawingIntelligence: string;
    sygmaAi: string;
    riskAssessment: string;
    organizations: string;
    users: string;
    clients: string;
    buildings: string;
    backupAudit: string;
    manual: string;
    collapse: string;
    expand: string;
  };
  topbar: {
    searchPlaceholder: string;
    organization: string;
    signOut: string;
    installApp: string;
    lightMode: string;
    darkMode: string;
    online: string;
    offline: string;
    pendingSync: string;
    synced: string;
  };
  common: {
    save: string;
    cancel: string;
    edit: string;
    delete: string;
    restore: string;
    create: string;
    close: string;
    search: string;
    filter: string;
    clearFilters: string;
    actions: string;
    noRecords: string;
    loading: string;
    printPdf: string;
    exportCsv: string;
    exportJson: string;
    readOnlyHint: string;
    demoBanner: string;
    confirm: string;
    viewDetails: string;
  };
  pages: {
    dashboardTitle: string;
    dashboardSubtitle: string;
    organizationsTitle: string;
    organizationsSubtitle: string;
    usersTitle: string;
    usersSubtitle: string;
    clientsTitle: string;
    clientsSubtitle: string;
    buildingsTitle: string;
    buildingsSubtitle: string;
    riskAssessmentTitle: string;
    riskAssessmentSubtitle: string;
    backupTitle: string;
    backupSubtitle: string;
    manualTitle: string;
    manualSubtitle: string;
  };
}

const ptBR: TranslationDictionary = {
  nav: {
    groupActive: 'Operação',
    groupGovernance: 'Documentação & Controle',
    dashboard: 'Dashboard',
    drawingIntelligence: 'Drawing · PDF & CAD',
    sygmaAi: 'SYGMA AI · Projetos',
    riskAssessment: 'Risco & Laudo PDF',
    organizations: 'Organizações',
    users: 'Usuários & Perfis',
    clients: 'Clientes',
    buildings: 'Edificações',
    backupAudit: 'Backup & Auditoria',
    manual: 'Manual de Uso (PDF)',
    collapse: 'Recolher menu',
    expand: 'Expandir menu',
  },
  topbar: {
    searchPlaceholder: 'Pesquisa global (Ctrl+K)',
    organization: 'Organização ativa',
    signOut: 'Sair',
    installApp: 'Instalar app',
    lightMode: 'Modo Dia',
    darkMode: 'Modo Noite',
    online: 'Online',
    offline: 'Offline',
    pendingSync: 'pendente(s) na fila',
    synced: 'Base local íntegra',
  },
  common: {
    save: 'Salvar',
    cancel: 'Cancelar',
    edit: 'Editar',
    delete: 'Excluir',
    restore: 'Restaurar',
    create: 'Novo registro',
    close: 'Fechar',
    search: 'Pesquisar',
    filter: 'Filtrar',
    clearFilters: 'Limpar filtros',
    actions: 'Ações',
    noRecords: 'Nenhum registro encontrado.',
    loading: 'Carregando dados...',
    printPdf: 'Imprimir / Salvar PDF',
    exportCsv: 'Exportar CSV',
    exportJson: 'Exportar JSON',
    readOnlyHint: 'Seu perfil possui acesso somente leitura para esta ação.',
    demoBanner: 'Registro fictício de demonstração',
    confirm: 'Confirmar',
    viewDetails: 'Detalhes',
  },
  pages: {
    dashboardTitle: 'Painel Gerencial',
    dashboardSubtitle: 'Indicadores reais atualizados a partir dos registros salvos para a organização ativa.',
    organizationsTitle: 'Organizações',
    organizationsSubtitle: 'Separação segura entre empresas, controle de licenciamento e troca de ambiente de trabalho.',
    usersTitle: 'Usuários & Controle de Acesso',
    usersSubtitle: 'Gestão de perfis de permissão, registros profissionais (CREA/CAU) e credenciais criptografadas.',
    clientsTitle: 'Clientes',
    clientsSubtitle: 'Cadastro central de contratantes vinculados à organização ativa, com arquivamento e histórico.',
    buildingsTitle: 'Edificações',
    buildingsSubtitle: 'Cadastro técnico de imóveis, parâmetros construtivos, histórico de reformas, anexos e passaporte digital.',
    riskAssessmentTitle: 'Avaliação de Risco de Incêndio & Gerador de PDF',
    riskAssessmentSubtitle: 'Matriz 5×5, índice técnico de 6 fatores, checklist de sistemas preventivos, plano de ação e emissão de relatório A4 em PDF.',
    backupTitle: 'Backup, Restauração & Auditoria',
    backupSubtitle: 'Cópias de segurança com verificação de integridade, restauração guiada, histórico de ações e portabilidade LGPD.',
    manualTitle: 'Manual Oficial de Uso',
    manualSubtitle: 'Guia prático ilustrado para leitura, impressão A4 e exportação em PDF — SYGMA AIS.',
  },
};

const ptPT: TranslationDictionary = {
  ...ptBR,
  nav: {
    ...ptBR.nav,
    users: 'Utilizadores & Perfis',
    backupAudit: 'Cópias & Auditoria',
    manual: 'Manual de Utilização (PDF)',
  },
  topbar: {
    ...ptBR.topbar,
    organization: 'Organização ativa',
    signOut: 'Terminar sessão',
    installApp: 'Instalar aplicação',
  },
  common: {
    ...ptBR.common,
    save: 'Guardar',
    delete: 'Eliminar',
    create: 'Novo registo',
    noRecords: 'Nenhum registo encontrado.',
    loading: 'A carregar dados...',
    demoBanner: 'Registo fictício de demonstração',
  },
  pages: {
    ...ptBR.pages,
    dashboardTitle: 'Painel de Gestão',
    usersTitle: 'Utilizadores & Controlo de Acesso',
    backupTitle: 'Cópias de Segurança & Auditoria',
    manualTitle: 'Manual Oficial de Utilização',
  },
};

const es: TranslationDictionary = {
  ...ptBR,
  nav: {
    groupActive: 'Operación',
    groupGovernance: 'Documentación y Control',
    dashboard: 'Panel',
    drawingIntelligence: 'Drawing · PDF y CAD',
    sygmaAi: 'SYGMA AI · Proyectos',
    riskAssessment: 'Riesgo y PDF',
    organizations: 'Organizaciones',
    users: 'Usuarios y Perfiles',
    clients: 'Clientes',
    buildings: 'Edificaciones',
    backupAudit: 'Respaldo y Auditoría',
    manual: 'Manual de Uso (PDF)',
    collapse: 'Contraer menú',
    expand: 'Expandir menú',
  },
  topbar: {
    searchPlaceholder: 'Búsqueda global (Ctrl+K)',
    organization: 'Organización activa',
    signOut: 'Salir',
    installApp: 'Instalar app',
    lightMode: 'Modo Día',
    darkMode: 'Modo Noche',
    online: 'En línea',
    offline: 'Sin conexión',
    pendingSync: 'pendiente(s) en cola',
    synced: 'Base local íntegra',
  },
  common: {
    save: 'Guardar',
    cancel: 'Cancelar',
    edit: 'Editar',
    delete: 'Eliminar',
    restore: 'Restaurar',
    create: 'Nuevo registro',
    close: 'Cerrar',
    search: 'Buscar',
    filter: 'Filtrar',
    clearFilters: 'Limpiar filtros',
    actions: 'Acciones',
    noRecords: 'No se encontraron registros.',
    loading: 'Cargando datos...',
    printPdf: 'Imprimir / Guardar PDF',
    exportCsv: 'Exportar CSV',
    exportJson: 'Exportar JSON',
    readOnlyHint: 'Su perfil tiene acceso de solo lectura para esta acción.',
    demoBanner: 'Registro ficticio de demostración',
    confirm: 'Confirmar',
    viewDetails: 'Detalles',
  },
  pages: {
    dashboardTitle: 'Panel Gerencial',
    dashboardSubtitle: 'Indicadores reales actualizados con los registros guardados de la organización activa.',
    organizationsTitle: 'Organizaciones',
    organizationsSubtitle: 'Separación segura entre empresas, licenciamiento comercial y cambio de entorno.',
    usersTitle: 'Usuarios y Control de Acceso',
    usersSubtitle: 'Gestión de perfiles de permiso, registros profesionales y credenciales cifradas.',
    clientsTitle: 'Clientes',
    clientsSubtitle: 'Registro central de clientes de la organización activa con archivo e historial.',
    buildingsTitle: 'Edificaciones',
    buildingsSubtitle: 'Catastro técnico de inmuebles, parámetros constructivos, reformas, adjuntos y pasaporte digital.',
    riskAssessmentTitle: 'Evaluación de Riesgo de Incendio y Generador PDF',
    riskAssessmentSubtitle: 'Matriz 5×5, índice técnico de 6 factores, lista de verificación, plan de acción y reporte A4 en PDF.',
    backupTitle: 'Respaldo, Restauración y Auditoría',
    backupSubtitle: 'Copias de seguridad verificadas, restauración guiada, historial de acciones y portabilidad.',
    manualTitle: 'Manual Oficial de Uso',
    manualSubtitle: 'Guía práctica ilustrada para impresión A4 y exportación en PDF — SYGMA AIS.',
  },
};

const en: TranslationDictionary = {
  ...ptBR,
  nav: {
    groupActive: 'Operations',
    groupGovernance: 'Documentation & Control',
    dashboard: 'Dashboard',
    drawingIntelligence: 'Drawing · PDF & CAD',
    sygmaAi: 'SYGMA AI · Projects',
    riskAssessment: 'Fire Risk & PDF',
    organizations: 'Organizations',
    users: 'Users & Roles',
    clients: 'Clients',
    buildings: 'Buildings',
    backupAudit: 'Backup & Audit',
    manual: 'User Manual (PDF)',
    collapse: 'Collapse menu',
    expand: 'Expand menu',
  },
  topbar: {
    searchPlaceholder: 'Global search (Ctrl+K)',
    organization: 'Active organization',
    signOut: 'Sign out',
    installApp: 'Install app',
    lightMode: 'Day Mode',
    darkMode: 'Night Mode',
    online: 'Online',
    offline: 'Offline',
    pendingSync: 'pending in queue',
    synced: 'Local data intact',
  },
  common: {
    save: 'Save',
    cancel: 'Cancel',
    edit: 'Edit',
    delete: 'Delete',
    restore: 'Restore',
    create: 'New record',
    close: 'Close',
    search: 'Search',
    filter: 'Filter',
    clearFilters: 'Clear filters',
    actions: 'Actions',
    noRecords: 'No records found.',
    loading: 'Loading data...',
    printPdf: 'Print / Save PDF',
    exportCsv: 'Export CSV',
    exportJson: 'Export JSON',
    readOnlyHint: 'Your role has read-only access for this action.',
    demoBanner: 'Fictitious demo record',
    confirm: 'Confirm',
    viewDetails: 'Details',
  },
  pages: {
    dashboardTitle: 'Management Dashboard',
    dashboardSubtitle: 'Live metrics backed by the saved records of the active organization.',
    organizationsTitle: 'Organizations',
    organizationsSubtitle: 'Clean isolation across companies, license management, and workspace switching.',
    usersTitle: 'Users & Access Control',
    usersSubtitle: 'Access profile management, professional license numbers, and encrypted credentials.',
    clientsTitle: 'Clients',
    clientsSubtitle: 'Central client registry isolated to the active organization with archive and history.',
    buildingsTitle: 'Buildings',
    buildingsSubtitle: 'Technical building registry, construction attributes, reform log, attachments, and digital passport.',
    riskAssessmentTitle: 'Fire Risk Assessment & PDF Generator',
    riskAssessmentSubtitle: '5×5 matrix, 6-factor risk index, fire protection checklist, action plan, and downloadable A4 PDF reports.',
    backupTitle: 'Backup, Restore & Audit',
    backupSubtitle: 'Verified backup export, guided restore, sync queue, audit history, and data portability.',
    manualTitle: 'Official User Manual',
    manualSubtitle: 'Practical illustrated guide formatted for A4 print and PDF export — SYGMA AIS.',
  },
};

export const TRANSLATIONS: Record<LocaleCode, TranslationDictionary> = {
  'pt-BR': ptBR,
  'pt-PT': ptPT,
  es,
  en,
};
