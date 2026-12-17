// apps/mobile/src/features/diet/marking/lateDietMark.ts
// CP-N3.3 (revisão) — Liga a fila (utils/reconnectSync, via utils/lateDietMarkHandler) à marcação: uma
// marcação desmarcada/desfeita enquanto o envio estava no ar e que CHEGOU ao
// servidor é resolvida por settleLateDietMark (considera o toque no ar e, no
// Desfazer de substituição, reenvia o anterior — G3). Importado só pelo
// efeito (useDietMealMarker), fora de dietMarkActions para os testes da
// marcação não puxarem a fila inteira.

import { setLateDietMarkHandler } from '../../../utils/lateDietMarkHandler.utils';
import { settleLateDietMark } from './dietMarkActions';

setLateDietMarkHandler(settleLateDietMark);
