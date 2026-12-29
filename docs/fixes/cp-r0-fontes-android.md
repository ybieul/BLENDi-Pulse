# CP-R0 — Fontes no Android

Base: `d9f1b65` (CP-N4.5). Nada commitado. `eas build` não foi rodado. `eas.json` e `app.json` não mudaram. Nenhuma pasta `android/` ou `ios/` foi criada no repo. Nenhuma biblioteca nova e nenhuma versão de pacote mudou.

## 1. Verificações

| Verificação | Resultado |
|---|---|
| Typecheck (`pnpm typecheck`: shared, API, mobile) | limpo |
| Lint (`pnpm lint`, mobile com `--max-warnings 0`) | limpo |
| Suíte shared | 606/606 |
| Suíte API | 2425/2425 |
| Suíte mobile | 192 suítes, 2398/2398 (antes 191 e 2363; os +35 são do teste-guarda) |
| Teste-guarda (`apps/mobile/src/config/fonts.guard.test.ts`) | 35/35. Conferido também que ele **falha** com o código antigo: com `TodayCard.tsx:165` de volta para `fontWeights.bold`, acusa "DM Mono 700 sem arquivo"; com o comentário antigo do token, acusa o peso 300 |
| Prebuild Android e iOS (pasta temporária fora do repo, apagada depois) | ver seção 7 |

## 2. Causa

- O `useFonts` registra cada arquivo com o nome da chave (`Syne_800ExtraBold`), não com o nome da família.
- **iOS:** `fontFamily: 'Syne'` + `fontWeight: '800'` funcionava porque o iOS acha a família pelo nome interno do .ttf e escolhe o peso.
- **Android:** a família `'Syne'` não existia. Todo estilo com `fonts.display`, `fonts.body` ou `fonts.mono` caía no Roboto, ou seja, o app inteiro.

## 3. Solução

| Arquivo | O que faz |
|---|---|
| `apps/mobile/src/config/fonts.js` (+ `fonts.d.ts`) | **Fonte única da lista**: família, pacote, peso e chave de cada arquivo. Também guarda os pesos aceitos sem arquivo (`WEIGHT_FALLBACKS`) e monta as props do plugin. É JS puro pelo mesmo motivo do `posthogSourceMapsCheck.js`: o loader do `app.config.ts` não transpila outros `.ts`, e o Metro também empacota este arquivo |
| `apps/mobile/app.config.ts` | Acrescenta `['expo-font', buildExpoFontPluginProps(...)]` depois dos plugins do `app.json`, que continuam iguais e na mesma ordem. A pasta de cada pacote vem de `require.resolve`, que segue os links do pnpm. Nenhum .ttf foi copiado para o repo |
| `apps/mobile/src/config/fontAssets.ts` | Mapa do `useFonts` montado a partir da mesma lista. O Metro exige `require` estático, então os 3 pacotes são importados aqui, mas as chaves saem da lista. Se uma chave não existir no pacote, o app falha alto em vez de cair na fonte do sistema sem aviso |
| `apps/mobile/App.tsx` | `useFonts(fontAssetMap)` no lugar dos 11 imports e da lista manual |
| `packages/shared/src/tokens.ts` | Comentário dos pesos do DM Sans corrigido (era "300 (Light)") e nota de que o teste-guarda confere esses comentários |
| 11 arquivos de tela/componente | Só o valor de `fontWeight` em 12 linhas (seção 5) |
| `docs/README.md` | Aviso em *Development Setup* (Expo Go no Android não serve para conferir fonte) e entrada no índice |

Por que o plugin entrou no `app.config.ts` e não no `app.json`: os caminhos dos .ttf dependem de onde o pnpm instalou os pacotes. No `app.json` seriam 11 caminhos fixos repetindo a lista.

## 4. Famílias e pesos

| Família (`fonts.*`) | Pesos com arquivo | Arquivos | Peso pedido sem arquivo |
|---|---|---|---|
| Syne (`display`) | 400, 500, 600, 700, 800 | `Syne_400Regular` … `Syne_800ExtraBold` | — |
| DM Sans (`body`) | 400, 500, 700 | `DMSans_400Regular`, `DMSans_500Medium`, `DMSans_700Bold` | **300 → 400** (aceito, testado) |
| DM Mono (`mono`) | 300, 400, 500 | `DMMono_300Light`, `DMMono_400Regular`, `DMMono_500Medium` | — |

- São os mesmos 11 arquivos que o `useFonts` já carregava. Nenhum arquivo entrou ou saiu.
- O XML do Android declara só esses pesos. Nenhum peso aponta para o arquivo de outro.

**DM Sans 300 (decisão de 29/12).** O pacote instalado (`@expo-google-fonts/dm-sans` 0.2.3) traz o DM Sans v1.200, que só tem 400, 500 e 700. O Light só existe no DM Sans v4.004 (pacote 0.4.x), que é outra versão do desenho e mudaria os ~470 textos do corpo. Por isso:
- o Light não foi carregado;
- quem pedir `fonts.body` + `fontWeights.light` recebe 400;
- não há entrada no XML para isso: o iOS e o Android escolhem sozinhos o peso mais próximo;
- o teste confere que essa escolha é **única** (sem empate) e igual a 400, e que o Android não aplica negrito falso.

Hoje nenhum estilo usa o peso 300, então nada muda na tela. O DM Mono Light continua carregado, porque o arquivo existe.

## 5. Pesos sem arquivo trocados nos estilos

Só o valor do peso mudou, sem nada de layout. Assim o resultado é o mesmo no iOS e no Android, sem depender de como cada sistema escolhe o peso.

**DM Sans 600 → `fontWeights.bold` (700), 7 linhas:**

| Arquivo | Linha |
|---|---|
| `apps/mobile/src/components/home/HomeGreetingHeader.tsx` | 117 |
| `apps/mobile/src/features/consent/HealthDataConsentContent.tsx` | 52 |
| `apps/mobile/src/features/weeklyReport/WeeklyReportSections.tsx` | 792 (`tileDelta`) |
| `apps/mobile/src/screens/ManageStackScreen.tsx` | 574 |
| `apps/mobile/src/screens/MeScreen.tsx` | 1589 |
| `apps/mobile/src/screens/PantryScannerScreen.tsx` | 1043 |
| `apps/mobile/src/screens/onboarding/OnboardingBodyScreen.tsx` | 444 |

**DM Mono 600 e 700 → `fontWeights.medium` (500), 5 linhas:**

| Arquivo | Linha | Antes |
|---|---|---|
| `apps/mobile/src/components/diary/DiaryMealsSection.tsx` | 140 (`kcal`) | 700 |
| `apps/mobile/src/components/diary/DiarySummaryCard.tsx` | 42 | 700 |
| `apps/mobile/src/features/diet/components/NutrientTotalsRow.tsx` | 32 (`kcal`) | 700 |
| `apps/mobile/src/features/diet/today/TodayCard.tsx` | 165 | 700 |
| `apps/mobile/src/screens/onboarding/OnboardingBodyScreen.tsx` | 421 | 600 |

O que cada troca evita:
- **DM Sans 600:** está a igual distância do 500 e do 700. No iOS, o React Native fica com o primeiro arquivo da lista do sistema quando há empate, e essa ordem é indefinida.
- **DM Mono 700:** o arquivo mais próximo é o 500. No Android 9+ o sistema aplica **negrito falso** quando o peso pedido é ≥600 e o arquivo está 200 ou mais abaixo; o iOS não faz isso.

## 6. useFonts: mantido

- **Por que fica:** 9 estilos usam o nome da chave direto, e só o `useFonts` registra esses nomes:

  | Estilo | Linhas |
  |---|---|
  | `'DMSans_400Regular'` | `LoginScreen.tsx:258`, `RegisterScreen.tsx:542`, `AuthInput.tsx:285`, `GoogleSignInButton.tsx:112`, `IngredientCheckItem.tsx:187` |
  | `'DMSans_500Medium'` | `AuthButton.tsx:161`, `IngredientCheckItem.tsx:158`, `:171`, `:177` |

  Ele também serve de reserva para rodar sem build nativo.
- **Sem conflito:** conferido no código do expo-font 14.0.12.
  - iOS: um arquivo que já está registrado (`alreadyRegistered`/`duplicatedName`) é aceito sem erro.
  - Android: o `useFonts` registra só o nome da chave, com um arquivo único, e não toca nas famílias `Syne`, `DM Sans` e `DM Mono` que o plugin registra.
- **Sem atraso novo:** a splash continua esperando o `useFonts`, como antes.
- **O que o teste-guarda exige:**
  - o `useFonts` tem exatamente as chaves da lista;
  - o `App.tsx` passa a ele só `fontAssetMap`;
  - todo nome de chave usado num estilo está no `useFonts`;
  - um nome de chave não vem com peso diferente do arquivo.
- **Para o redesign:** trocar esses 9 estilos por `fonts.body` + `fontWeights.regular`/`medium`. Depois disso o `useFonts` vira só reserva.

## 7. Conferência do projeto nativo (sem aparelho)

- **Como:** `npx expo prebuild --platform all --no-install` numa cópia do repo em pasta temporária fora dele. A cópia foi sem `.git`, sem nenhum `.env` e com `node_modules` ligado aos originais só para leitura. Foi apagada depois.
- **Resultado:** os 11 `.ttf` copiados para `res/font` são idênticos byte a byte aos dos pacotes.

**Android, `app/src/main/res/font/`:** 11 `.ttf` (`syne_400regular.ttf` … `dm_mono_500medium.ttf`) e um XML por família:

```xml
<!-- xml_dm_sans.xml -->
<font-family xmlns:app="http://schemas.android.com/apk/res-auto">
  <font app:font="@font/dm_sans_400regular" app:fontStyle="normal" app:fontWeight="400"/>
  <font app:font="@font/dm_sans_500medium" app:fontStyle="normal" app:fontWeight="500"/>
  <font app:font="@font/dm_sans_700bold" app:fontStyle="normal" app:fontWeight="700"/>
</font-family>
<!-- xml_syne.xml: 400, 500, 600, 700, 800 · xml_dm_mono.xml: 300, 400, 500 -->
```

**Android, `MainApplication.kt`, logo depois de `super.onCreate()`:**

```kotlin
// @generated begin xml-fonts-init - expo prebuild (DO NOT MODIFY)
ReactFontManager.getInstance().addCustomFont(this, "Syne", R.font.xml_syne)
ReactFontManager.getInstance().addCustomFont(this, "DM Sans", R.font.xml_dm_sans)
ReactFontManager.getInstance().addCustomFont(this, "DM Mono", R.font.xml_dm_mono)
// @generated end xml-fonts-init
```

**iOS:**
- `Info.plist` → `UIAppFonts` com os 11 arquivos, de `Syne_400Regular.ttf` a `DMMono_500Medium.ttf`.
- O projeto Xcode referencia os 11 `.ttf` como recurso.

**Repo:**
- `app.json` e `eas.json` sem mudança (`git diff` vazio).
- O plugin entrou só pelo `app.config.ts`.
- Sem `android/` nem `ios/` no repo, e as duas pastas estão no `.gitignore`.

## 8. Teste-guarda

`apps/mobile/src/config/fonts.guard.test.ts` falha se:

1. **Estilos pedem algo sem arquivo.** Lê todo `.ts`/`.tsx` de `src/` e o `App.tsx` pela árvore do TypeScript, não por grep. Cobre objetos de estilo e atributos JSX (`<SvgText fontFamily=… fontWeight=…>`), e falha quando:
   - um par família + peso não tem arquivo, a não ser pelos pesos de `WEIGHT_FALLBACKS`;
   - um `fontFamily`/`fontWeight` tem valor que não dá para saber. Vale: token, texto, `'bold'`/`'normal'` ou condicional deles. Uma variável qualquer ou um atalho `{ fontWeight }` reprova;
   - a família não está na lista nem é um nome de chave do `useFonts`;
   - um nome de chave vem com outro peso.
2. **As listas divergem.** O plugin no `app.config.ts` é comparado com a lista; o `useFonts` (`fontAssetMap`) tem de ter as mesmas chaves; o `App.tsx` tem de passar só esse mapa.
3. **Os arquivos não batem.** Um arquivo da lista não existe no disco, ou o `.ttf` não é da família e do peso declarados. O teste lê o nome interno da família e o `usWeightClass`, o que pega uma troca de pacote que mude o desenho ou os nomes.
4. **Tokens e lista divergem.** As famílias da lista têm de ser exatamente os valores de `fonts` dos tokens, e os comentários "Pesos: …" do `tokens.ts` têm de bater com a lista. Foi um comentário errado que escondeu o problema do peso 300.
5. **O peso aceito sem arquivo é ambíguo.** Falha se ele empatar entre dois arquivos ou causar negrito falso no Android.

O próprio guarda tem testes com 12 exemplos que devem reprovar e 8 que devem passar, para ele não virar um teste que nunca falha.

## 9. Riscos

- **Android 7 e 8 (API 24–27): risco aceito.** O Expo 54 ainda aceita essas versões, mas nelas o React Native só conhece normal e negrito, e isso não se resolve pelo plugin:
  - 500 e 600 saem como Regular;
  - 800 sai como Bold.
- **Expo Go no Android não serve para conferir fonte.** O Expo Go não roda config plugins. Lá o `'Syne'` + peso continua caindo no Roboto, e só os 9 estilos com nome de chave aparecem certos. Para fonte, use build nativo. Aviso também em `docs/README.md` (*Development Setup*).
- **Caminhos no projeto Xcode:** apontam para a pasta real do pnpm (`node_modules/.pnpm/@expo-google-fonts+syne@0.2.3/…`). Como o projeto é gerenciado e o EAS roda o prebuild em cada build, isso se recalcula sozinho. Só seria problema se alguém commitasse `ios/`.
- **Atualizar `@expo-google-fonts/*` para 0.4.x muda tudo:** o DM Sans vira v4 (outro desenho, com 100 a 900) e os arquivos mudam de pasta. O guarda falha nesse caso (caminho e nome interno), de propósito: a troca deve ser um CP com conferência visual.
- **iPhone:** o que muda está na seção 10.

## 10. Roteiro para testar depois

**Emulador Android (não precisa da conta do Google Play):**

1. **APK pelo EAS:**
   - rodar `eas build --platform android --profile preview`; o perfil `preview` já é `distribution: internal` + `buildType: apk`. Ele exige as variáveis do PostHog no ambiente `preview` (CP-N1.6) e o `GOOGLE_SERVICES_JSON`;
   - instalar o APK no emulador (Android Studio → Device Manager → um AVD com Android 14) arrastando o arquivo para a janela, ou com `adb install <arquivo>.apk`.
2. **Ou local:** `npx expo run:android` em `apps/mobile`, com Android Studio e SDK instalados. Isso gera `android/`, que está no `.gitignore` e não deve ser commitada.
3. **O que conferir:**
   - títulos em Syne: Home (saudação), cabeçalhos de tela e números grandes do Progresso;
   - corpo em DM Sans, em Regular, Medium e Bold;
   - números do Diário e da Dieta em DM Mono Medium, sem negrito "borrado": `DiarySummaryCard`, a coluna de kcal das refeições, `NutrientTotalsRow` e `TodayCard`;
   - comparar lado a lado com o iPhone: o desenho das letras deve ser o mesmo.
4. **Opcional:** um AVD com Android 8.1 (API 27) mostra o risco da seção 9 (500/600 como Regular).

**iPhone:**
- **O que pode mudar (só peso, sem layout):** os 7 textos de DM Sans 600 da seção 5 agora são Bold. Antes o iOS escolhia entre Medium e Bold pela ordem do sistema. Se ele pegava Bold, nada muda; se pegava Medium, esses textos ficam um pouco mais grossos:
  - saudação da Home (`HomeGreetingHeader`);
  - texto de consentimento de dados de saúde;
  - variação nos blocos do relatório semanal (`tileDelta`);
  - Gerenciar stack;
  - linha da tela Eu (`MeScreen:1589`);
  - Pantry Scanner (`:1043`);
  - onboarding do corpo (`:444`).
- **DM Mono 600/700 → 500:** no iPhone não muda nada, porque o iOS já mostrava Medium, o arquivo mais próximo.
- **Peso 300:** não aparece em nenhuma tela, então nada muda.

## 11. Fora deste CP (para o redesign)

**13 estilos com peso e sem família.** Saem na fonte do sistema (SF/Roboto), a não ser que herdem a família de um texto pai:

| Arquivo | Linha | Peso |
|---|---|---|
| `src/components/diary/DiaryEditSheet.tsx` | 202 | bold |
| `src/components/diary/DiarySegmentedControl.tsx` | 48 | bold |
| `src/components/me/EditSettingSheet.tsx` | 172 | bold |
| `src/components/pantryScanner/PantryCamera.tsx` | 449 | bold |
| `src/components/pulseAi/PulseAITabBar.tsx` | 105 | bold |
| `src/components/ui/UnitSystemToggle.tsx` | 66 | bold |
| `src/features/diet/components/useDietFormStyles.ts` | 55 | bold |
| `src/features/progress/ProgressSections.tsx` | 517 | bold |
| `src/features/register/useRegisterFormStyles.ts` | 40 | bold |
| `src/features/weeklyReport/WeeklyReportSections.tsx` | 796 | bold |
| `src/screens/CompleteProfileScreen.tsx` | 504 | medium |
| `src/screens/PantryScannerScreen.tsx` | 1360 | medium |
| `src/screens/onboarding/OnboardingBodyScreen.tsx` | 475 | medium |

(caminhos relativos a `apps/mobile/`)

**Outros pontos:**
- **Itálico:** 2 estilos usam DM Sans 400 itálico (`ActiveRecipeHeader.tsx:155`, `RecipeCard.tsx:589`). O arquivo itálico existe no pacote mas não é carregado, então as duas plataformas inclinam a letra artificialmente. Carregá-lo mudaria o iPhone, por isso ficou fora. O guarda confere família + peso, não o estilo itálico.
- **Estilos montados em partes:** o guarda lê cada objeto de estilo sozinho. Não vê a família vinda de um estilo e o peso de outro (array `[a, b]`), nem um texto filho que herda a família do pai.
- **Perfil `development` do `eas.json`:** tem `developmentClient: true`, mas o `expo-dev-client` não está instalado. Só importa se alguém usar esse perfil; para fonte, use o `preview`.

## 12. Licença

- **Fontes:** Syne, DM Sans e DM Mono usam a **SIL Open Font License 1.1**. Está nos metadados de cada `.ttf`: tabela `name`, IDs 0, 13 e 14, com copyright e "licensed under the SIL Open Font License, Version 1.1", link `scripts.sil.org/OFL`.
  - Syne: © 2019 The Syne Project Authors.
  - DM Sans: © 2014-2017 Indian Type Foundry, com o nome reservado "Poppins" (o DM Sans deriva dele), e © 2019 Google LLC.
  - DM Mono: © 2020 The DM Mono Project Authors.
- **O que a OFL permite e pede:** permite embutir no app, inclusive comercial. Pede que o aviso e a licença acompanhem a fonte, e aceita que isso vá nos metadados do arquivo, como aqui. Também proíbe vender a fonte sozinha e usar o nome reservado ("Poppins") numa versão **modificada**. Não modificamos nada.
- **Pacotes npm `@expo-google-fonts/*`:** licença MIT (o código do pacote).
