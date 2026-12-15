// apps/api/src/config/trustProxy.ts
// CP-N2.3 (achado #5) — Quantos proxies o Express deve confiar para achar o
// IP do cliente (req.ip), que os limitadores de cadastro, login, OTP e
// "esqueci a senha" usam como chave.
//
// Sem isto (trust proxy desligado), atrás do Railway req.ip é o endereço do
// proxy de borda do Railway — o MESMO para todo mundo: todos os usuários
// caíam num limite só (10 logins errados de quaisquer pessoas em 15 min
// bloqueavam o login de todos naquele IP de borda).
//
// Por que 1 salto (e não `true`):
//   • No Railway o tráfego público chega por UM proxy de borda, que encaminha
//     para o serviço e acrescenta o IP de quem conectou nele ao
//     X-Forwarded-For. Não há outro proxy nosso (sem Cloudflare na frente).
//   • Com 1, o Express pega a entrada MAIS À DIREITA do X-Forwarded-For — a
//     que a borda do Railway escreveu. Um cliente que mande o próprio
//     "X-Forwarded-For: 1.2.3.4" só consegue pôr texto À ESQUERDA dela, que
//     é ignorado: não dá para falsificar o IP nem fugir do limite.
//   • `true` confiaria em todos os saltos e usaria a entrada MAIS À ESQUERDA,
//     que é exatamente a que o cliente controla (a documentação do Express
//     e do express-rate-limit desaconselham por isso).
//   • Se um dia entrar outro proxy na frente (ex.: Cloudflare), o número sobe
//     para 2 pela variável TRUST_PROXY_HOPS, sem mudar código.
//
// Como conferir depois do deploy: a linha `http/request` traz `ipFromProxy`
// (true = o IP veio do X-Forwarded-For) e `ipHash` (hash com sal do IP, só
// com LOG_USER_HASH_SALT). Dois aparelhos em redes diferentes devem ter
// ipHash diferentes; o mesmo aparelho mandando um X-Forwarded-For inventado
// deve manter o mesmo ipHash.
//
// Em development o padrão é 0 (sem proxy): rodando local não há borda, e
// confiar num salto deixaria qualquer chamada escolher o próprio IP.

export type NodeEnv = 'development' | 'staging' | 'production';

/** Padrão por ambiente quando TRUST_PROXY_HOPS não está definido. */
export function defaultTrustProxyHops(nodeEnv: NodeEnv): number {
  return nodeEnv === 'development' ? 0 : 1;
}

/** Valor para app.set('trust proxy', …): sempre um NÚMERO de saltos, nunca `true`. */
export function resolveTrustProxyHops(nodeEnv: NodeEnv, configured: number | undefined): number {
  return configured ?? defaultTrustProxyHops(nodeEnv);
}
