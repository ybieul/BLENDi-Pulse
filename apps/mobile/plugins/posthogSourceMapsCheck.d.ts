// Tipos de posthogSourceMapsCheck.js (JS puro para o app.config.ts carregar sem transpilar).
type Env = Record<string, string | undefined>;

export declare const PROFILES_THAT_UPLOAD: readonly string[];
export declare const REQUIRED_VARIABLES: readonly string[];
export declare function missingPostHogSourceMapVariables(env: Env): string[];
export declare function assertPostHogSourceMapVariables(env?: Env): void;
