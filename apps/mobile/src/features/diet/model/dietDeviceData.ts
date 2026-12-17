// apps/mobile/src/features/diet/model/dietDeviceData.ts
// CP-N3.2 (risco D4) — Tudo da dieta que mora no aparelho FORA do React Query
// e é da conta: o rascunho da Minha dieta, a revision guardada depois do
// próprio DELETE (D11) e resultados do FoodPicker ainda não entregues.
// Chamado por clearAccountDeviceData (store/auth.store.ts) na troca de conta.
// O cache do React Query (dieta, alimentos, refeições salvas — inclusive o
// persistido) já sai inteiro em clearAccountQueryCache. O "Desfazer" de
// arquivar/apagar se limpa sozinho no fim de sessão (hooks/dietUndo.ts).
// Sem import de serviço/API aqui: o auth.store importa este arquivo.

import { resetDietDraftStore } from './dietDraftStore';
import { clearKnownDietRevision } from './dietRevision';
import { clearFoodPickerResults } from './foodPickerResult';

export function clearDietDeviceData(): void {
  resetDietDraftStore();
  clearKnownDietRevision();
  clearFoodPickerResults();
}
