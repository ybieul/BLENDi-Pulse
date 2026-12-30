# Redesign do BLENDi Pulse — mockups aprovados

Fonte única do visual do redesign. Aprovados pelo Gabriel em 22/12/2026 (Progresso e Relatório) e 29/12/2026 (R1 a R8).

Canvas original: https://claude.ai/artifact/389MK9mrMK8A5G6bpkGpMP

Cada arquivo `.dc.html` mostra a tela no tema escuro e no claro, lado a lado (dados de exemplo). Os PNGs exportados do canvas ficam em `png/`.

| Grupo | Arquivos | Rodada |
|---|---|---|
| Progresso e Relatório (bloco 4, já implementado) | `Main.dc.html`, `Report.dc.html`, `Info.dc.html` | — |
| R1 · Home | `Home.dc.html` | 1 |
| R2 · Diário e Registrar | `Diario.dc.html`, `Registrar.dc.html` | 1 |
| R3 · Minha dieta e Metas | `Dieta.dc.html`, `Editor.dc.html`, `Metas.dc.html` | 1 |
| R4 · Perfil | `Perfil.dc.html` | 2 |
| R5 · Pulse AI e Pantry | `PulseAI.dc.html`, `Pantry.dc.html` | 2 |
| R6 · Blend | `Blend.dc.html` | 2 |
| R7 · Onboarding | `Onboarding.dc.html` (modelo para todos os passos) | 3 |
| R8 · Paywall | `Paywall.dc.html` | 3 |

Regras para implementar:
- O mockup define visual, hierarquia e ordem. Comportamento, dados e regras continuam os do app atual, salvo decisão registrada no prompt da rodada.
- Nada hardcoded: cores, medidas e tipografia saem dos tokens (`packages/shared`), textos do i18n. Valores do mockup (nomes, números, `[PREÇO]`) são exemplo.
- Ícones de letra nos mockups (R, A, S, H, B…) são lugares para os ícones reais do app.
- Para abrir: o arquivo depende do runtime do canvas; use o link acima ou os PNGs.

## Teste no aparelho

O roteiro único do redesign inteiro (R0 a R9), com as passadas de claro, escuro, inglês, fonte máxima e leitor de tela, fica em [`ROTEIRO-TESTE-APARELHO.md`](ROTEIRO-TESTE-APARELHO.md). Listas de compras, folhas, avisos e o balão do tutorial (R9) não têm mockup: seguem a linguagem de Minha dieta e o kit.
