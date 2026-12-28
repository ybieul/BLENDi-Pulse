// apps/api/src/services/demoSeed/demoSeedArgs.ts
// CP-N4.0 — Argumentos do scripts/seed-demo-data.ts, pelo parseScriptArgs
// dos outros scripts (estendido com `--nome=valor`):
//   --email=<email>  obrigatório (a conta alvo; nunca impresso)
//   --apply          grava (sem ele: dry-run)
//   --dry-run        explícito (não junto com --apply)
//   --clean          limpeza (também dry-run sem --apply)
import { parseScriptArgs } from '../historyMaintenance.service';
import { DemoSeedRefusal } from './accountData';

export interface DemoSeedArgs {
  email: string;
  apply: boolean;
  clean: boolean;
}

export const DEMO_SEED_FLAGS = ['--clean'] as const;
export const DEMO_SEED_VALUED = ['--email'] as const;

export function parseDemoSeedArgs(argv: readonly string[]): DemoSeedArgs {
  let parsed: ReturnType<typeof parseScriptArgs>;
  try {
    parsed = parseScriptArgs(argv, DEMO_SEED_FLAGS, DEMO_SEED_VALUED);
  } catch (error) {
    throw new DemoSeedRefusal(error instanceof Error ? error.message : 'Argumentos inválidos.');
  }
  const email = parsed.values.get('--email');
  if (!email) throw new DemoSeedRefusal('Informe a conta: --email=<email>.');
  return { email, apply: parsed.apply, clean: parsed.flags.has('--clean') };
}
