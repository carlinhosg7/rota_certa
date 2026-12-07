// Regra especifica da coordenacao B2B; nao altera os demais usuarios.
export function ehGiselle(value: unknown): boolean {
  const u = (value ?? {}) as Record<string, unknown>;
  return String(u.usuario ?? "").trim().toLowerCase() === "giselle";
}
export function giselleB2B(value: unknown): boolean {
  const u = (value ?? {}) as Record<string, unknown>;
  return ehGiselle(u) && String(u.perfil ?? "").trim().toUpperCase() === "GERENTE" &&
    String(u.codigo_supervisor ?? "").trim().replace(/\.0+$/, "") === "9920";
}
