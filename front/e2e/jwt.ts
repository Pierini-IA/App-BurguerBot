/**
 * JWT de prueba con la forma del que emite el backend (`roles: [{ authority }]`).
 * La firma es falsa: el proxy no la verifica (solo rutea), el backend sí.
 */
export function fakeJwt(rol: string, overrides: Record<string, unknown> = {}): string {
  const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const ahora = Math.floor(Date.now() / 1000);
  const payload = { sub: "e2e", roles: [{ authority: rol }], iat: ahora, exp: ahora + 3600, ...overrides };
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.firma-falsa`;
}
