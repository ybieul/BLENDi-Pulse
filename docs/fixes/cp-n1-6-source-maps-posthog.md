# CP-N1.6 — Source maps do app no PostHog (erros legíveis com arquivo e linha)

Base: `25b370e` (CP-N1.5). Sem commit. Nada enviado ao PostHog, nenhum `eas build` / `eas env` / `eas update` rodado, nenhuma variável criada no EAS. Nenhum valor de `.env` ou de variável de ambiente impresso: as conferências olharam só presença.

## 0. Resumo

| Item | Estado |
|---|---|
| `posthog-react-native` | `4.85.1` → **`4.90.1`** (exato, sem `^`) |
| CLI `hog` | devDependency **`hog@1.2.1`** (exato) em `apps/mobile` |
| Metro | `apps/mobile/metro.config.js` com `getPostHogExpoConfig(__dirname)` |
| Plugin | `app.json` → `["posthog-react-native/expo", { "skipOnConflict": true }]` |
| Falta de chave | `app.config.ts` para o build de preview/production no EAS sem `HOG_PERSONAL_API_KEY`/`HOG_PROJECT_ID`, com mensagem clara |
| Erro de teste | Segurar a versão no Perfil (Me) → "Gerar erro de teste". Só fora da produção |
| `eas.json` | `env.EXPO_PUBLIC_APP_ENV` por perfil e `HOG_NO_TELEMETRY=1` |
| Verificação | typecheck (3), lint (3), shared 211/211, API 2033/2033, mobile 104 suítes / 1464 testes |

Arquivos: `apps/mobile/{package.json, app.json, app.config.ts, eas.json, metro.config.js}`, `apps/mobile/plugins/posthogSourceMapsCheck.{js,d.ts,test.ts}`, `apps/mobile/src/config/appEnv{,.test}.ts`, `apps/mobile/src/services/analytics.service{,.test}.ts`, `apps/mobile/src/screens/MeScreen{,.test}.tsx`, `apps/mobile/src/locales/{en,pt-BR}.json`, `pnpm-lock.yaml`.

## 1. O que mudou de 4.85.1 para 4.90.1 no que o app usa

Fontes: CHANGELOG do `posthog-react-native` (4.85.2 a 4.90.1) e do `@posthog/core` (1.62.0 → 1.72.0, que a 4.90.1 puxa), e diff dos tipos públicos (`dist/posthog-rn.d.ts`, `dist/types.d.ts`, `dist/error-tracking/index.d.ts`) das duas versões.

| O que o app usa | Mudou? |
|---|---|
| Construtor `new PostHog(apiKey, options)` | Não. Os tipos só ganharam campos (`setAppLanguage`, opções de session replay). Nada foi removido nem renomeado |
| `errorTracking.autocapture` (`uncaughtExceptions`, `unhandledRejections`, `console`) | Não. `error-tracking/index.d.ts` só mudou um comentário |
| `before_send` | Core 1.71.0: o evento entregue ao `before_send` passa a trazer também `options` (opções da chamada). O nosso filtro espalha `...event`, então esse campo passa sem mudança. Nada a ajustar |
| `captureException` | Sem mudança de assinatura. Core 1.67.2 só deixou mais rápido capturar um objeto não-`Error` muito largo |
| `identify` / `reset` | Core 1.71.0: `identify()` com id feito só de espaços vira no-op com aviso. Core 1.71.5: resposta de feature flag que chega depois de `reset()`/`identify()` é descartada. Nós usamos o id do Mongo, então não muda nada |
| `captureAppLifecycleEvents` | 4.87.3: os eventos de ciclo de vida continuam saindo mesmo se `Linking.getInitialURL()` rejeitar (correção) |
| `enableSessionReplay` (`false`) | 4.87.2: com replay desligado, não saem mais propriedades de debug de replay. 4.89.0 trouxe novidades de replay. Não afeta o app: replay continua desligado |
| Envio de source maps | 4.85.2: corrige o `posthog-xcode.sh` quando o EAS define `SOURCEMAP_FILE`. 4.87.4: plugin e metro passam a declarar `@babel/runtime` (dependência nova, já instalada). 4.90.0: os scripts usam o `hog` quando ele está instalado |
| Outras | 4.88.2: uma entrada corrompida na fila guardada não trava mais o envio. 4.88.1: grava a última atividade da sessão no máximo a cada 5 s (menos escrita no MMKV) |

**Peer dependencies:** a lista é a mesma da 4.85.1, e todas são opcionais. Nada novo a instalar. A única dependência nova é `@babel/runtime` (dependência direta, não peer). `@posthog/react-native-plugin` continua peer opcional e o app não usa.

**Opções do `analytics.service.ts`:** iguais. Só atualizei os comentários que citavam a versão. Os testes do analytics e do filtro de privacidade passam sem mudança.

**`expo-application`:** o modo de release padrão (`event`) liga cada erro à versão do app usando `$app_version`/`$app_build`. O SDK lê esses valores do `expo-application` (opcional). O pnpm já liga o `expo-application@7.0.8`, que vem pelo `expo-notifications`, à 4.90.1 (está no lockfile). Os erros saem com versão e build.

## 2. Como o `hog` é encontrado no build, e por quê

Li `tooling/posthog-xcode.sh` e `tooling/posthog.gradle` da 4.90.1.

- **iOS (`posthog-xcode.sh`, `find_posthog_tool`)** procura nesta ordem: `$HOME/.posthog/hog` → `$(npm prefix -g)/bin/hog` → `$(npm root)/.bin/hog` → `command -v hog`. O script roda com o diretório atual em `ios/`, e `npm root` a partir de `ios/` devolve `apps/mobile/node_modules`. Conferido no projeto gerado pelo prebuild: acha `apps/mobile/node_modules/.bin/hog`. Sem `hog` e sem `posthog-cli`, o script para o build com "hog not found".
- **Android (`posthog.gradle`, `PostHogCli.resolveHogPath`)** procura nesta ordem: `node --print "require.resolve('hog/package.json')"` a partir de `android/` → `<reactRoot>/node_modules/hog/bin/hog.cjs` ou `.bin/hog` → `npm root` → `npm prefix -g` → `hog` no PATH. Conferido a partir de `android/`: o `require.resolve` acha o `hog` pelo link do pnpm. Sem nenhum dos dois CLIs, lança `GradleException("hog not found…")`.

**Escolha: devDependency `hog@1.2.1` em `apps/mobile`, sem hook do EAS.** Os dois scripts acham o CLI dentro do projeto, a versão fica travada no lockfile e não depende de instalação global na máquina do EAS.

**Instalação pelo pnpm 9:** o `hog` não tem `postinstall` e não baixa nada. O binário vem de um pacote por plataforma, via `optionalDependencies` (`@posthog/hog-linux-x64`, `@posthog/hog-darwin-arm64`, `-darwin-x64`, `-linux-arm64`, os `-musl` e Windows). Todos estão no lockfile e o pnpm instala só o da máquina: linux-x64 no Android do EAS, darwin no iOS do EAS. O lançador `bin/hog.cjs` escolhe o pacote pela plataforma, inclusive glibc/musl. Local (macOS arm64): `hog --version` → `1.2.1`.

## 3. O que o plugin muda no Xcode e no Gradle

Conferido num `expo prebuild --no-install --clean` (ver §5).

**Xcode**
- Fase "Bundle React Native code and images": antes da chamada ao `react-native-xcode.sh` entram `export POSTHOG_SKIP_ON_CONFLICT=1` e o `posthog-xcode.sh` como invólucro. A linha fica `` `…posthog-xcode.sh` `…react-native-xcode.sh` ``. O script do PostHog define `SOURCEMAP_FILE`, roda o script do RN (que gera bundle + mapa composto do Hermes), guarda o mapa e depois roda `hog error-tracking clone` e `hog error-tracking upload <pasta> --kind hermes --skip-on-conflict`.
- `ENABLE_USER_SCRIPT_SANDBOXING = NO` nas 4 configurações de build (padrão do plugin, para o CLI poder ler `.git`).
- **Debug não envia:** o template do Expo exporta `SKIP_BUNDLING=1` em Debug. Depois do script do RN, o `posthog-xcode.sh` sai em "SKIP_BUNDLING enabled; skipping hog upload calls". Por isso o perfil `development` (Debug) não envia nem falha por falta de chave. Ele só precisa do `hog` instalado, e o `hog` está no projeto.

**Gradle**
- `android/app/build.gradle`: `project.ext.posthogReactNativeSkipOnConflict = true` e `apply from:` do `posthog.gradle` do pacote, resolvido com `node --print require.resolve(...)`.
- O `posthog.gradle` só cria as tarefas de envio para variantes que **não** são debug (`!v.name.contains("debug")`). O perfil `development` (debug) não envia. `preview` (APK release) e `production` (AAB release) enviam.
- `MainActivity.kt` ganhou o bloco gerado `posthog-new-intent` (`override fun onNewIntent(intent) { setIntent(intent); super.onNewIntent(intent) }`). Decisão 3: fica ligado.

Não liguei `uploadNativeSymbols`, `dotenvFile`, `disableSandboxing: false` nem `releaseMode` (todos no padrão).

## 4. Falhar alto sem a chave (decisão 4)

**O que o CLI faz sem credenciais (testado):** `hog error-tracking upload` com um mapa Hermes real, em ambiente limpo (sem `HOG_*`, `HOME` temporário, telemetria desligada e host apontando para uma porta local fechada, para não haver rede), sai com **código 3** e "hog couldn't find PostHog credentials". O mesmo acontece só com `HOG_PROJECT_ID`. O script do Xcode repassa o código e o Gradle falha na tarefa. **Sem a checagem, o build já falharia, mas só no fim da compilação nativa e com mensagem genérica.**

**A checagem:** `apps/mobile/plugins/posthogSourceMapsCheck.js`, chamada no começo do `app.config.ts`:

- Só age com `EAS_BUILD === 'true'` e `EAS_BUILD_PROFILE` igual a `preview` ou `production`.
- Só testa presença: valor ausente, vazio ou só espaços conta como faltando. Não imprime, não compara e não devolve valor. A mensagem leva só os nomes:
  `PostHog source maps: faltam HOG_PERSONAL_API_KEY/HOG_PROJECT_ID no ambiente "preview" do EAS. Crie as variáveis no expo.dev (Project → Environment variables) ou com `eas env:create` e rode o build de novo. Passo a passo: docs/fixes/cp-n1-6-source-maps-posthog.md.`
- **Por que no `app.config.ts`:** segundo a documentação do EAS, `EAS_BUILD`, `EAS_BUILD_PROFILE` etc. são "exposed to each job and can be used within any build step" e "not available when evaluating app.config.js locally". As variáveis secretas "are not available during build configuration resolution in EAS CLI", mas no servidor "all of the environment variables from the selected environment will be used during the build process". O app.config é lido no servidor do EAS antes do prebuild, com as variáveis já presentes. O `app.config.ts` já lê `GOOGLE_SERVICES_JSON`, uma variável de arquivo secreta, do mesmo jeito. Então o build para logo no começo. Na máquina do Gabriel (`eas build`, `expo start`, jest), `EAS_BUILD` não existe e nada roda. **Não precisei de hook do EAS.**
- Arquivo `.js` puro: o loader do app.config transpila só o próprio `app.config.ts`. Os tipos ficam em `posthogSourceMapsCheck.d.ts`.

**Conferido localmente com `expo config`:** sem variáveis = ok. `EAS_BUILD=true EAS_BUILD_PROFILE=preview` = erro acima. `production` = mesmo erro com "production". `development` = ok.

**Teste:** `plugins/posthogSourceMapsCheck.test.ts` cobre preview/production sem as duas, só uma faltando (o teste confere que o valor da outra não aparece na mensagem), vazio/espaços, com as duas, fora do EAS e o perfil development.

## 5. Botão escondido de erro de teste (decisão 5)

- **Indicador de produção:** não havia nenhum (nem `EXPO_PUBLIC_*`, nem extra, nem channel). Entrou `"env": { "EXPO_PUBLIC_APP_ENV": "<perfil>" }` nos três perfis do `eas.json`, lido por `isProductionBuild()` em `src/config/appEnv.ts`. Só `development` e `preview` contam como "não é produção". Ausente, vazio ou desconhecido contam como produção.
  - Consequência: no `expo start` local, sem a variável, o app se comporta como produção e o botão não aparece. Para ver o botão local, ponha `EXPO_PUBLIC_APP_ENV=development` no seu `.env`.
- **Gatilho:** segurar 1,5 s o texto da versão (`v1.0.0`) no fim do Perfil (`MeScreen.tsx`, abaixo de "Excluir Conta"). Em produção o texto não tem `onLongPress`: o gatilho não existe.
- **Ação:** `Alert` nativo ("Gerar erro de teste?" / Cancelar / "Gerar erro de teste") → `sendSourceMapTestError()` (nova, em `analytics.service.ts`) → toast "Erro de teste enviado", ou "O PostHog não está configurado neste build. Nada foi enviado." quando não há chave.
- `sendSourceMapTestError()` cria `new Error('BLENDi source map test')` (`name = 'SourceMapTestError'`) dentro do `analytics.service.ts` e chama `client.captureException`. Por isso o evento passa pelo `before_send` (filtro de privacidade). Contexto: só `area: 'diagnostics'`, `operation: 'source-map-test'`, `screen`, `appVersion` e `platform`, montado pelo mesmo `buildProperties` do `captureAppError`. Nada da conta, nada de saúde. Não lança e não derruba nada. Fica fora do limite de repetição do `captureAppError` para que cada teste saia de fato.
- Textos en e pt-BR em `me.sourceMapTest.*`.
- **Testes:**
  - `MeScreen.test.tsx`: o gatilho não existe com `EXPO_PUBLIC_APP_ENV=production` nem sem a variável. Em preview/development, segurar pede confirmação e só envia depois do "confirmar". Sem PostHog, mostra o aviso de nada enviado.
  - `appEnv.test.ts`: a regra de produção.
  - `analytics.service.test.ts`: mensagem fixa, `Error` criado no nosso código, só as chaves permitidas, falha do SDK não lança. Também confere que o `before_send` **preserva** `chunk_id`, `filename`, `function`, `lineno` e `colno` do frame Hermes. É por eles que o PostHog acha o mapa, e um filtro que mexesse neles quebraria a simbolização sem aviso.

## 6. Conferências locais (Tarefa 6)

Feitas numa cópia do repositório fora dele (pasta temporária do sistema, sem `.env`, instalada com `pnpm install --prefer-offline --frozen-lockfile`). A cópia foi apagada depois. Não há `ios/`, `android/` nem saída de export no repositório, e a pasta `apps/mobile/dist` não foi tocada.

**`expo prebuild --no-install --clean` (ios e android), sem nenhuma `HOG_*`:**
- ✅ Fase do Xcode chama o `posthog-xcode.sh` antes do `react-native-xcode.sh`, com `export POSTHOG_SKIP_ON_CONFLICT=1` (texto em §3).
- ✅ `app/build.gradle` aplica o `posthog.gradle` (com `posthogReactNativeSkipOnConflict = true`).
- ✅ `MainActivity.kt` tem o bloco `@generated begin posthog-new-intent`.
- ✅ `ENABLE_USER_SCRIPT_SANDBOXING = "NO"` nas 4 configurações.

**`expo export --platform ios --platform android --dump-sourcemap` (pasta temporária):**
- Saída: `index-….hbc` (bytecode Hermes) + `index-….hbc.map` por plataforma. O mapa é o composto do Hermes: tem `x_hermes_function_offsets` e `debugId`.
- ✅ iOS: `debugId` do mapa `3d6be278-…` aparece dentro do `.hbc`. Android: `e98b40cb-…` também. É o mesmo ID no bundle e no mapa.
- **Comparação com a configuração padrão do Expo** (mesmo export iOS sem o `metro.config.js`): o Expo 54 também escreve um `debugId` no mapa, mas esse ID **não está no bundle** (0 ocorrências). Sem o plugin, o app não teria como dizer ao PostHog qual mapa usar. Esta é a única diferença entre as duas configurações. Comparando campo a campo, `getDefaultConfig(root)` e `getPostHogExpoConfig(root)` dão **0 diferenças em 94 campos**, e `watchFolders` (raiz, `apps/mobile`, `apps/api`, `packages/shared`) e `resolver.nodeModulesPaths` (`apps/mobile/node_modules`, `node_modules` da raiz) são iguais. O plugin entra só dentro do serializador (`unstable_beforeAssetSerializationPlugins`), que é uma função e não aparece na comparação. O export acima mostra o efeito dele.

**Shim `vendor/hermes-compiler`:**
- ✅ Repassa todos os argumentos (`exec "$TARGET" "$@"`). `osx-bin/hermesc -emit-binary -out t.hbc -output-source-map t.js` gerou `t.hbc` e `t.hbc.map` com `x_hermes_function_offsets`.
- Achado: no RN 0.81 / Expo 54 **ninguém chama esse shim**. O Gradle (`hermesCommand` do template do Expo), o `react-native-xcode.sh` (hermesc do pod `hermes-engine`) e o `@expo/metro-config` (`exportHermes.js`) usam `react-native/sdks/hermesc/<os>/hermesc` direto. O shim não atrapalha nada. Fica como está (não é escopo deste CP).

**Também conferido:** `expo start` sem `HOG_*` sobe e serve o bundle iOS de desenvolvimento (HTTP 200). O jest roda sem `HOG_*` (suíte completa verde).

## 7. Outras decisões deste CP

- **`HOG_NO_TELEMETRY=1` no `eas.json`:** o `hog` manda telemetria anônima de uso ao PostHog por padrão (`--no-telemetry`, env `HOG_NO_TELEMETRY`). Desliguei nos três perfis. Não é segredo e não muda o envio dos mapas.
- **O mapa leva o código-fonte:** o `.map` tem `sourcesContent`, ou seja, o nosso código JS/TS (e o das bibliotecas) vai para o PostHog junto com o mapa. É o que permite mostrar a linha do código no erro. O bundle não tem segredo que já não esteja no app publicado: as `EXPO_PUBLIC_*` já ficam embutidas no app de qualquer jeito.
- **Metadados de git:** fora do GitHub Actions/Vercel, o `hog` não anexa commit/branch ao envio. Isso não afeta a simbolização. A versão do erro vem do app (modo `event`).

## 8. PASSO A PASSO PARA O GABRIEL

Os nomes de menu do PostHog e do expo.dev podem variar um pouco. Se algo não bater, procure pelos termos entre aspas.

1. **Criar a chave pessoal no PostHog e achar o número do projeto**
   1. No PostHog (us.posthog.com), clique no seu avatar (canto inferior esquerdo) → "Account settings" → "Personal API keys" → "Create personal API key".
   2. Nome: `EAS source maps BLENDi`.
   3. Em "Organization & project access", escolha **só o projeto do BLENDi Pulse** (não "All").
   4. Em "Scopes", marque **somente** "Error tracking" → **Write** (`error_tracking:write`).
   5. Crie e copie a chave (começa com `phx_`). Ela aparece uma vez só. Não cole em arquivo do repositório nem em chat.
   6. Número do projeto: "Project settings" → "Project ID". É o número que também aparece na URL (`/project/<número>`).
2. **Criar as variáveis no EAS (preview e production)**
   - Pelo site: expo.dev → projeto `blendi-pulse` → "Environment variables" → "Add variable":
     - `HOG_PERSONAL_API_KEY`, visibilidade **Secret**, ambientes **preview** e **production**.
     - `HOG_PROJECT_ID`, visibilidade Plain text ou Sensitive, ambientes **preview** e **production**.
   - Ou pelo terminal, em `apps/mobile` (troque os `<…>`; o valor da chave fica só no seu terminal):
     ```bash
     eas env:create --name HOG_PERSONAL_API_KEY --value "<sua-chave-phx>" --environment preview --environment production --visibility secret --scope project
     eas env:create --name HOG_PROJECT_ID --value "<numero-do-projeto>" --environment preview --environment production --visibility plaintext --scope project
     eas env:list --environment preview
     ```
     Se a sua versão do `eas-cli` não reconhecer `env:create`, rode `eas env:create --help` ou `eas env --help` para ver o nome atual. A documentação nova também mostra `eas env:set` com as mesmas opções. Não rodei nenhum comando `eas env` aqui.
   - `HOG_HOST` não é necessário: o app usa a nuvem dos EUA.
3. **Rodar o build preview do M1**: `eas build --profile preview --platform all` (ou uma plataforma por vez). Se faltar alguma variável, o build para logo no começo com "PostHog source maps: faltam …". No log do passo de bundle (iOS: "Bundle React Native code and images"; Android: tarefa `…_PostHogUpload_…`) devem aparecer as linhas `output: hog - …` do envio.
4. **Conferir os symbol sets no PostHog**: "Error tracking" → "Settings"/"Configuration" → "Symbol sets". Deve haver um symbol set novo por plataforma, com o horário do build. Se o build rodar de novo com o mesmo JS, o `skipOnConflict` pula o envio repetido em vez de falhar.
5. **Testar no app**: instale o build preview → aba Perfil (Me) → role até o fim → **segure por 1,5 s** o texto da versão (`v1.0.0`) → "Gerar erro de teste" → toast "Erro de teste enviado". No PostHog: "Error tracking" → procure "BLENDi source map test". O primeiro frame deve mostrar `src/services/analytics.service.ts`, a função `sendSourceMapTestError` e a linha. Se aparecer `index.android.bundle:1:…` ou `main.jsbundle`, o symbol set não casou: confira o passo 4. Em build de produção o gatilho não existe.

## 9. Se um dia usarmos EAS Update (OTA)

O `eas update` não envia mapas sozinho: os scripts do PostHog só rodam no build nativo. Como o `metro.config.js` já injeta o debug ID em qualquer bundle, o caminho seria:

```bash
# em apps/mobile, com HOG_PERSONAL_API_KEY e HOG_PROJECT_ID no ambiente do terminal/CI
npx expo export --platform all --dump-sourcemap --output-dir dist-update
eas update --skip-bundler --input-dir dist-update --branch <branch> --message "<msg>"
npx hog error-tracking upload dist-update/_expo/static/js --kind hermes --skip-on-conflict
```

O export usa a mesma configuração do Metro, então o bundle publicado e os mapas enviados têm o mesmo debug ID. A pasta `dist-update` não deve ir para o git (`dist/` já está no `.gitignore`; inclua `dist-update/` se for usar). Confira os comandos na documentação do PostHog e do EAS no dia, porque não foram testados aqui.

## 10. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ os 3 "Done" |
| `pnpm lint` (shared, api, mobile) | ✅ os 3 "Done", 0 avisos |
| `pnpm test`: shared | ✅ 211 / 211 |
| `pnpm test`: API | ✅ 2033 / 2033 |
| `pnpm test`: mobile | ✅ 104 suítes, 1464 testes |

Observação: o aviso "not wrapped in act(...)" no `MeScreen.test.tsx` vem de animação do RN e já existia na base (44 ocorrências antes da mudança). Não é falha.
