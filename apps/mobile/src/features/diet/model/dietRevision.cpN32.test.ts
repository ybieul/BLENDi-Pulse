// apps/mobile/src/features/diet/model/dietRevision.cpN32.test.ts
// CP-N3.2 (correções, M2) — O R+1 do próprio DELETE (D11) fica gravado no
// aparelho por conta: sobrevive a um reinício do app, não vale para outra
// conta, sai depois de um PUT que deu certo e no fim de sessão
// (clearDietDeviceData ← clearAccountDeviceData). Só um número e o id da conta.

// O "disco": um Map fora dos módulos, que o reinício (jest.isolateModules) não apaga.
const mockDisk = new Map<string, string>();
jest.mock('../../../config/storage', () => ({
  createAppStorage: (namespace: string) => ({
    getString: (key: string) => mockDisk.get(`${namespace}:${key}`),
    set: (key: string, value: string | number | boolean) => mockDisk.set(`${namespace}:${key}`, String(value)),
    delete: (key: string) => mockDisk.delete(`${namespace}:${key}`),
  }),
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});

type RevisionModule = typeof import('./dietRevision');
type DeviceDataModule = typeof import('./dietDeviceData');

/** Carrega os módulos do zero, como num app recém-aberto. */
function freshApp(): { revision: RevisionModule; deviceData: DeviceDataModule } {
  let loaded: { revision: RevisionModule; deviceData: DeviceDataModule } | null = null;
  jest.isolateModules(() => {
    loaded = {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- módulo recarregado depois do "reinício"
      revision: require('./dietRevision') as RevisionModule,
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- idem
      deviceData: require('./dietDeviceData') as DeviceDataModule,
    };
  });
  if (!loaded) throw new Error('módulos não carregaram');
  return loaded;
}

beforeEach(() => mockDisk.clear());

describe('CP-N3.2 (correções) — R+1 do DELETE persistido (M2)', () => {
  it('sobrevive ao reinício do app (só para a mesma conta)', () => {
    freshApp().revision.rememberDeletedDietRevision('user-1', 6);

    const { revision } = freshApp();
    expect(revision.getKnownRevisionAfterDelete('user-1')).toBe(7);
    expect(revision.getKnownRevisionAfterDelete('user-2')).toBeNull();
    expect(revision.getKnownRevisionAfterDelete(null)).toBeNull();
    // O que fica no disco é só o número e a conta.
    expect([...mockDisk.values()].map(value => JSON.parse(value) as unknown)).toEqual([{ userId: 'user-1', revision: 7 }]);
  });

  it('PUT bem-sucedido limpa (clearKnownDietRevision) e o reinício não traz de volta', () => {
    const first = freshApp().revision;
    first.rememberDeletedDietRevision('user-1', 2);
    first.clearKnownDietRevision();
    expect(freshApp().revision.getKnownRevisionAfterDelete('user-1')).toBeNull();
  });

  it('troca de conta (clearDietDeviceData) apaga o número gravado', () => {
    freshApp().revision.rememberDeletedDietRevision('user-1', 3);
    freshApp().deviceData.clearDietDeviceData();
    expect(freshApp().revision.getKnownRevisionAfterDelete('user-1')).toBeNull();
    expect(mockDisk.size).toBe(0);
  });

  it('sem conta ou revision inválida: nada é gravado', () => {
    const { revision } = freshApp();
    revision.rememberDeletedDietRevision(undefined, 4);
    revision.rememberDeletedDietRevision('user-1', -1);
    expect(mockDisk.size).toBe(0);
  });

  it('registro corrompido no disco é ignorado', () => {
    mockDisk.set('blendi-pulse:diet_known_revision_after_delete', '{"userId":"user-1","revision":"x"}');
    expect(freshApp().revision.getKnownRevisionAfterDelete('user-1')).toBeNull();
  });
});
