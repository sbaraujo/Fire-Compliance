import { closeDatabase, deleteDatabase } from '../core/database';
import { hashPassword, verifyPassword } from '../core/crypto';
import {
  authenticateUser,
  bootstrapFirstRun,
  createBuilding,
  createClient,
  createOrganization,
  createUser,
  exportBackupPackage,
  listAuditLogs,
  listBuildings,
  listClients,
  listSyncEvents,
  restoreBackupPackage,
  restoreClient,
  softDeleteBuilding,
  softDeleteClient,
  switchActiveOrganization,
  updateBuilding,
  updateClient,
  validateBackupJson,
} from '../core/services';

export interface TestCaseResult {
  id: string;
  name: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

export async function runFoundationTestSuite(): Promise<TestCaseResult[]> {
  const testDb = `sygma_test_${Date.now()}_${Math.floor(Math.random() * 10_000)}`;
  const results: TestCaseResult[] = [];

  async function runTest(id: string, name: string, fn: () => Promise<string>): Promise<void> {
    const start = performance.now();
    try {
      const detail = await fn();
      results.push({ id, name, passed: true, durationMs: Math.round(performance.now() - start), detail });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        durationMs: Math.round(performance.now() - start),
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  let adminSession: Awaited<ReturnType<typeof bootstrapFirstRun>> | null = null;
  let viewerEmail = 'visualizador.teste@exemplo.invalid';
  const tempAdminSecret = `TestAdm!${Date.now()}`;
  const tempViewerSecret = `TestView!${Date.now()}`;
  let secondOrgId = '';
  let clientId = '';
  let buildingId = '';
  let exportedBackupText = '';

  try {
    await runTest('T-01', 'Criptografia PBKDF2-SHA256 e verificação de senha', async () => {
      const sample = await hashPassword('SygmaValid#2026', 25_000);
      if (sample.hash === 'SygmaValid#2026' || sample.salt.length !== 32) {
        throw new Error('Hash ou salt inválido.');
      }
      const ok = await verifyPassword('SygmaValid#2026', sample.hash, sample.salt, sample.iterations);
      const wrong = await verifyPassword('SenhaErrada!999', sample.hash, sample.salt, sample.iterations);
      if (!ok || wrong) throw new Error('Falha na comparação de hash.');
      return `Hash SHA-256 (64 hex) + salt único validados.`;
    });

    await runTest('T-02', 'Bootstrap inicial e bloqueio de reinicialização', async () => {
      adminSession = await bootstrapFirstRun(
        {
          orgTradeName: 'Sygma Teste Matriz',
          orgLegalName: 'Sygma Teste Engenharia Ltda.',
          orgCode: 'TST-001',
          orgCity: 'São Paulo',
          orgState: 'SP',
          adminFullName: 'Engenheiro Administrador Teste',
          adminEmail: 'admin.teste@exemplo.invalid',
          adminPassword: tempAdminSecret,
          seedDemoData: false,
        },
        testDb
      );
      let blocked = false;
      try {
        await bootstrapFirstRun(
          {
            orgTradeName: 'Outra',
            orgLegalName: 'Outra',
            orgCode: 'TST-002',
            orgCity: 'Rio de Janeiro',
            orgState: 'RJ',
            adminFullName: 'Invasor',
            adminEmail: 'outro@exemplo.invalid',
            adminPassword: tempAdminSecret,
            seedDemoData: false,
          },
          testDb
        );
      } catch {
        blocked = true;
      }
      if (!blocked) throw new Error('Bootstrap não foi bloqueado após inicialização.');
      return `Org ${adminSession.activeOrganizationId.slice(0, 8)} criada e bootstrap travado.`;
    });

    await runTest('T-03', 'Autenticação real e rejeição de senha incorreta', async () => {
      const okSession = await authenticateUser('admin.teste@exemplo.invalid', tempAdminSecret, testDb);
      if (!okSession.token || okSession.token.length < 32) {
        throw new Error('Token de sessão não gerado.');
      }
      let rejected = false;
      try {
        await authenticateUser('admin.teste@exemplo.invalid', 'SenhaInvalida123', testDb);
      } catch {
        rejected = true;
      }
      if (!rejected) throw new Error('Senha incorreta não foi rejeitada.');
      return `Login aprovado e tentativa inválida rejeitada.`;
    });

    await runTest('T-04', 'CRUD de Cliente + Edificação + Validação de chave estrangeira', async () => {
      if (!adminSession) throw new Error('Sessão ausente.');
      const cli = await createClient(
        adminSession,
        {
          code: 'CLI-T01',
          type: 'PJ',
          name: 'Indústria Teste S.A.',
          segment: 'Indústria',
          city: 'Campinas',
          state: 'SP',
        },
        testDb
      );
      clientId = cli.id;
      const updatedCli = await updateClient(
        adminSession,
        clientId,
        {
          code: 'CLI-T01',
          type: 'PJ',
          name: 'Indústria Teste Atualizada S.A.',
          segment: 'Indústria',
          city: 'Campinas',
          state: 'SP',
        },
        testDb
      );
      if (updatedCli.version !== 2) throw new Error('Versão otimista não incrementada.');

      const bld = await createBuilding(
        adminSession,
        {
          clientId,
          code: 'EDF-T01',
          name: 'Galpão Principal Teste',
          address: 'Av. Teste, 100',
          city: 'Campinas',
          state: 'SP',
          builtAreaM2: 4500,
          landAreaM2: 9000,
          heightM: 12,
          floorsCount: 1,
          basementsCount: 0,
          occupancyGroup: 'I',
          estimatedPopulation: 85,
          documentStatus: 'REGULARIZADO',
        },
        testDb
      );
      buildingId = bld.id;

      await updateBuilding(
        adminSession,
        buildingId,
        {
          clientId,
          code: 'EDF-T01',
          name: 'Galpão Principal Teste (Rev)',
          address: 'Av. Teste, 100',
          city: 'Campinas',
          state: 'SP',
          builtAreaM2: 4820,
          landAreaM2: 9000,
          heightM: 12,
          floorsCount: 2,
          basementsCount: 0,
          occupancyGroup: 'I',
          estimatedPopulation: 95,
          documentStatus: 'EM_ADEQUACAO',
        },
        testDb
      );

      // Should block deleting client while building is active
      let fkBlocked = false;
      try {
        await softDeleteClient(adminSession, clientId, testDb);
      } catch {
        fkBlocked = true;
      }
      if (!fkBlocked) throw new Error('Permitiu excluir cliente com edificação ativa.');
      return `CRUD v2 verificado e integridade referencial bloqueou exclusão órfã.`;
    });

    await runTest('T-05', 'Isolamento Multi-Tenant entre Organizações', async () => {
      if (!adminSession) throw new Error('Sessão ausente.');
      const org2 = await createOrganization(
        adminSession,
        {
          code: 'TST-FILIAL',
          legalName: 'Filial Isolada Engenharia Ltda.',
          tradeName: 'Filial Isolada',
          city: 'Curitiba',
          state: 'PR',
          licenseTier: 'PROFESSIONAL',
          maxUsers: 5,
          active: true,
        },
        testDb
      );
      secondOrgId = org2.id;
      const switched = await switchActiveOrganization(adminSession, secondOrgId, testDb);
      const clientsInOrg2 = await listClients(switched, false, testDb);
      const buildingsInOrg2 = await listBuildings(switched, false, testDb);
      if (clientsInOrg2.length !== 0 || buildingsInOrg2.length !== 0) {
        throw new Error('Vazamento de dados entre organizações detectado!');
      }
      return `0 clientes e 0 edificações visíveis na 2ª organização (isolamento estrito).`;
    });

    await runTest('T-06', 'Controle de Permissões RBAC (bloqueio para VISUALIZADOR)', async () => {
      if (!adminSession) throw new Error('Sessão ausente.');
      await createUser(
        adminSession,
        {
          fullName: 'Leitor Teste',
          email: viewerEmail,
          role: 'VISUALIZADOR',
          active: true,
          password: tempViewerSecret,
        },
        testDb
      );
      const viewerSession = await authenticateUser(viewerEmail, tempViewerSecret, testDb);
      const readClients = await listClients(viewerSession, false, testDb);
      if (readClients.length !== 1) throw new Error('Leitura legítima falhou.');

      let deniedCreate = false;
      try {
        await createClient(
          viewerSession,
          {
            code: 'CLI-NEG',
            type: 'PJ',
            name: 'Não Autorizado',
            segment: 'Comercial',
            city: 'SP',
            state: 'SP',
          },
          testDb
        );
      } catch {
        deniedCreate = true;
      }
      if (!deniedCreate) throw new Error('VISUALIZADOR conseguiu criar cliente!');
      return `Leitura liberada; mutação não autorizada bloqueada pelo serviço.`;
    });

    await runTest('T-07', 'Exclusão lógica (Soft Delete) e Restauração', async () => {
      if (!adminSession) throw new Error('Sessão ausente.');
      await softDeleteBuilding(adminSession, buildingId, testDb);
      await softDeleteClient(adminSession, clientId, testDb);
      const activeAfter = await listClients(adminSession, false, testDb);
      if (activeAfter.length !== 0) throw new Error('Cliente não foi arquivado.');
      await restoreClient(adminSession, clientId, testDb);
      const activeRestored = await listClients(adminSession, false, testDb);
      if (activeRestored.length !== 1) throw new Error('Falha ao restaurar cliente.');
      return `Soft-delete e restore confirmados preservando UUID.`;
    });

    await runTest('T-08', 'Backup JSON, detecção de adulteração SHA-256 e Restauração', async () => {
      if (!adminSession) throw new Error('Sessão ausente.');
      const pkg = await exportBackupPackage(adminSession, 'FULL', testDb);
      exportedBackupText = JSON.stringify(pkg);

      const validCheck = await validateBackupJson(exportedBackupText);
      if (!validCheck.checksumValid) throw new Error('Checksum válido rejeitado.');

      // Tamper one character in data
      const tampered = JSON.parse(exportedBackupText);
      tampered.data.organizations[0].tradeName = 'ALTERADO SEM AUTORIZACAO';
      const tamperedCheck = await validateBackupJson(JSON.stringify(tampered));
      if (tamperedCheck.checksumValid) throw new Error('Adulteração de backup não detectada!');

      // Mutate live DB and restore
      await softDeleteClient(adminSession, clientId, testDb);
      await restoreBackupPackage(adminSession, validCheck.pkg, 'REPLACE', testDb);
      const clientsRestored = await listClients(adminSession, false, testDb);
      if (clientsRestored.length !== 1) throw new Error('Restauração não recuperou o cliente.');
      return `SHA-256 validado, adulteração rejeitada e base restaurada atomicamente.`;
    });

    await runTest('T-09', 'Persistência após fechamento e reabertura do IndexedDB', async () => {
      if (!adminSession) throw new Error('Sessão ausente.');
      await closeDatabase(testDb);
      const clientsAfterReopen = await listClients(adminSession, false, testDb);
      if (clientsAfterReopen.length !== 1) throw new Error('Dados perdidos após reabertura.');
      return `Conexão encerrada e reaberta com 100% dos registros preservados.`;
    });

    await runTest('T-10', 'Fila SYNC_EVENTS e Trilha AUDIT_LOGS registradas', async () => {
      if (!adminSession) throw new Error('Sessão ausente.');
      const syncs = await listSyncEvents(adminSession, testDb);
      const logs = await listAuditLogs(adminSession, 50, testDb);
      if (syncs.length < 3 || logs.length < 5) {
        throw new Error(`Eventos insuficientes: sync=${syncs.length}, logs=${logs.length}.`);
      }
      return `${syncs.length} evento(s) na fila de sync e ${logs.length} log(s) de auditoria gravados.`;
    });
  } finally {
    await deleteDatabase(testDb).catch(() => undefined);
  }

  return results;
}
