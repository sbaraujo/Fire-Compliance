/**
 * Curated local media assets provided by SYGMA AIS.
 * Prioritizes official brand marks, images with Brazilian Portuguese labels,
 * and clean technical visuals without conflicting third-party branding.
 */

export const BRAND_ASSETS = {
  logo: '/assets/aistudio/Logo_SYGMA_SMS_III_reduzido_4_ea56f638.jpg',
  icon: '/assets/aistudio/fire-cog_5494b6e7.png',
} as const;

export const TECHNICAL_MEDIA = {
  /** Engenheira em passarela industrial com tubulação "ÁGUA DE INCÊNDIO / HIDRANTE" e planta técnica em português */
  industrialInspectionPt: {
    src: '/assets/aistudio/N_sYSuO5aZVNyM-fMzzBvZydV_6en4p3Rab1fvIUvgv5fqTSpMr1bxq01XLgNA9Zi7OSaQT0-_1GaqCzOEMrQfa-tEhqbpVbTUsljq_pfHROXf02cDdZ_edUtLpAiAGvRdo2_NdpwEZQwqxphyT8BMpW6zsqqPq8VfCpjBGGMFdk_rCF4uDgQdjzuYX2hs60_1c50a231.jfif',
    alt: 'Engenheira de segurança contra incêndio analisando planta técnica em tablet ao lado de tubulação identificada como Água de Incêndio e Hidrante',
    caption: 'Inspeção técnica em rede industrial de hidrantes e chuveiros automáticos (Água de Incêndio) com conferência digital em tablet.',
  },
  /** Engenheira revisando projeto técnico AVCB / NBR 13434 / pasta Vistoria Bombeiros (Português) */
  projectAvcbPt: {
    src: '/assets/aistudio/wYdC987hNs-pJCfpAFTMLPvA4eeZx54wilgCaZyA7L_Nrpn4nX5KW8rMbwxMAKnHMCK2YCc-co2Qe7-rFo-pikMpfkbRKIvyJnd2f7bPUGPWm42DzyNL_eQ7KLE2aWwMcKlFayfCfSP8r8RqcEwLz9laHpw64GHYoDuUiGlaL5n-T8Bqy5ZM-AeJBSqvLJIk_02eefe60.jfif',
    alt: 'Projetista revisando planta baixa de projeto técnico AVCB e norma NBR 13434 em mesa digitalizadora',
    caption: 'Análise e compatibilização de projeto técnico para regularização (AVCB / NBR 13434) e documentação de vistoria do Corpo de Bombeiros.',
  },
  /** Corte arquitetônico 3D BIM com rede de combate a incêndio e casa de bombas */
  bimPipingCutaway: {
    src: '/assets/aistudio/2ZaBECxduYafXVHJjOX9HOpGmdZUuzoUYwHx9tdGNjo4TJIhvE0l5zoQrYHafm1LVQTRREj1KoyMRDBoTeouYYZ5YQqA1LEZQqZAMdlWwlBU7DA_tGfeotKvshVRn85FPB8dlLLOYibA-gYZM8-y1NbzfBWacE9-jnEU87G4FkAXOCvcE2R0vi0ydJVn7hpz_48af4de7.jfif',
    alt: 'Modelo tridimensional de edificação destacando colunas de tubulação de incêndio e casa de bombas',
    caption: 'Representação espacial de colunas hidráulicas de proteção contra incêndio, anéis de distribuição e casa de bombas.',
  },
  /** Diagrama de central de detecção e alarme integrada a zonas, detectores e dampers */
  detectionAlarmZones: {
    src: '/assets/aistudio/pTmYTPx2_opjXboM4D1Q_c2IGpONEnvvWqll6XdXtRhBCXS-OuTv5l_m1Hox93h9936DvC2n4f6iKPQ9wSI8gzJ8r5pDYs8PlhsrHcMMipo4Bdbs0L6RSi7T_Zhr9H0_LXIINjOriKHgkM8U7l9-LumIpYGaL4gmRpr3LdJ_RZ4hY_auauAM8p3dUN9l__1__e8e12e68.jfif',
    alt: 'Esquema técnico de central de alarme de incêndio interligada a detectores de fumaça, acionadores manuais, sirenes e compartimentação por zonas',
    caption: 'Esquema de setorização: central de detecção e alarme, detectores pontuais, acionadores, sinalizadores e controle de fumaça.',
  },
  /** Engenheiro na casa de bombas conferindo manômetros e planta em tablet */
  pumpRoomAudit: {
    src: '/assets/aistudio/2d9qQBEdfu5FfOiAXKU5ojhMHnSXjBjf945zCG-a47xoiGQRkSOOy-tHqCLmMI1CnsJ7tRZSYnXdlTa2coBmazU76kBaoa4S7z3npHGPNYr-G2xRIMYC8pdU6_9X6eRXl1nvmDzUZPzv4SvFSvAfx67bGgyeWYak1qidtx7fw5cuHU_Bt2FsfBXNDS5QyfW0_1b947a3f.jfif',
    alt: 'Engenheiro com capacete verificando válvulas, manômetros e tubulação vermelha de incêndio com tablet em mãos',
    caption: 'Vistoria em casa de bombas e válvulas de governo e alarme (VGA) com apoio de registro offline em campo.',
  },
  /** Engenheiro em escritório técnico projetando casa de bombas e conferindo planta */
  cadDesignDesk: {
    src: '/assets/aistudio/82hWJ9qSMO77EQg90sKchWs5vNZu2ZOj-NuVopde5d-w6y-Tx4z3Dqve4fLKGflxAkuDlfe1u31EC56qL63RAftw88A9QDPfJCDZLXky_PvFH3ZDsBmvzR4hhTz3OhKIBvwCAcuYowKmL_rrjAaD8Uy3QtJAUo3rdSP7O0m_oPPXbGY65BkgLr-WWl1Hng0a_9fc8d6e7.jfif',
    alt: 'Engenheiro responsável revisando planta impressa e modelo hidráulico em estação de trabalho',
    caption: 'Revisão de engenharia, memoriais descritivos e compatibilização de válvulas e instrumentação em estação técnica.',
  },
  /** Inspeção de extintores com QR Code e tablet */
  extinguisherQrInspection: {
    src: '/assets/aistudio/rFkudx8bzwLoUtupXvt0nyRkgJTabNorlYFXJ3I2VtGD_MAKqlLDoMXgLHMv3tqNrbaK6ymc8ChLmVDC-MMWJ9FknzIDneL91rY1KFuePw6daLMnGICVXkbpQjlyM-4qoUYgTA4TZaEbQAhKU3IoI6FWSa8MuPyEs5A_RttGPuTKiw4LTUuhceyr6ToudEX5_57527641.jfif',
    alt: 'Técnico realizando inspeção de extintores identificados com etiqueta de QR Code utilizando tablet',
    caption: 'Rastreabilidade de ativos em campo via etiqueta QR Code e checklist digital.',
  },
  /** Inspeção hospitalar de extintor e abrigo de hidrante */
  hospitalInspection: {
    src: '/assets/aistudio/gsiA3Gj9nqtSIoJ08gyEFXGFEhNTg0TGjWIOFWqzA149Ka5-1TAw89EoSeuTkuuMTh5eYrJPvMyDF1BbFZe5mLqy6C34pA3NaeoscmRS4z_WxpU6weWr9PvQq64A5KKN0AV5NLoNtH6SuI_Mb1rg1jKkD5RzM5-lUKvz366_-WzoDKqRpd7ZyHatNxLy6UWb_b301c923.jfif',
    alt: 'Dois profissionais inspecionando extintor de incêndio e caixa de hidrante em ambiente hospitalar',
    caption: 'Auditoria em edificação assistencial de saúde (Grupo H) — verificação de acessibilidade e integridade de equipamentos.',
  },
  /** Simulação conceitual de evacuação e propagação de incêndio */
  evacuationConcept: {
    src: '/assets/aistudio/hqy7d6LfoL4OUbhEnO2XLAVZWNCjZmu4dR1HV9NvpfMLwfTx3CCxg189izuAbD3QM86bhQmwV955aaa6krH0dJgXHMdis-U7sHNHwGw6xmlUaITEgl4Gyy92zL-0Qkir3uIzy2GDr1w27l8-Wdcsy_KZFHMtlDIZZIwTmxBtm4gvYrT5h5QHTxPuXZI8cByJ_bbf93fa4.jfif',
    alt: 'Simulação conceitual de rotas de fuga, fluxo de ocupantes e frente de calor em pavimento corporativo',
    caption: 'Estudo conceitual de saídas de emergência, população estimada e distâncias máximas a percorrer.',
  },
  /** Central de monitoramento corporativo */
  operationsCenter: {
    src: '/assets/aistudio/yRRw5Ea0SqiilzMmn9Edz-zIOAh7k4jo4qGXnMQkj9GzEflH7ke8ajeOfc_EAieG5Jzj7ryEdbr2oAVWVIiU3IYSAs2q_MJnoHmWzh6_eYv6OVvSGSn6Z2oEUBeFNNQS2NeC5mM0o4tyFTqT_uF_XRthUrqOEuKHJJDwIfoyDxkMjFQQ4-dGCiQEkVgGzkCO_21787db3.jfif',
    alt: 'Centro de controle com painéis de acompanhamento de edificações e plantas setorizadas',
    caption: 'Visão corporativa multi-unidade: governança centralizada de portfólio de edificações e conformidade documental.',
  },
} as const;
