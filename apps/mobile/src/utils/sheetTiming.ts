// CP-N3.2 (correções) — Tempo de uma folha (Modal com animationType="slide")
// descendo. Até lá ela ainda conta como na tela: no iOS, um Alert ou uma
// navegação para outra tela modal disparados nesse meio tempo podem não
// aparecer (o UIAlertController é apresentado sobre a janela que está saindo).
// Fonte única: a folha do "+ Registrar" (REGISTER_SHEET_CLOSE_MS) e as folhas
// da dieta (useRunAfterSheetClose) usam este valor.

/** Tempo da folha descendo (ms). */
export const SHEET_CLOSE_MS = 450;
