import "server-only";
import { lerListaSafetechMaterializada } from "./carteira-materializada";
import { cookies } from "next/headers";
import { validarToken } from "@/lib/auth";
import { carregarCarteira2027, type ClienteCarteira } from "@/lib/carteira-2027-data";

// Lista privada passa a vir da materializacao validada.
// A integridade de 11.512 codigos e validada no modulo server-only.
export const COOKIE_SAFETECH = "kidy_carteira_visao";
const codigo = (v: unknown) => String(v ?? "").trim().replace(/\.0+$/, "");
export function adminSafetech(u: Record<string, unknown> | null | undefined): boolean {
  return String(u?.usuario ?? "").trim().toLowerCase() === "admin" &&
    ["ADMIN", "ADMINISTRADOR"].includes(String(u?.perfil ?? "").trim().toUpperCase());
}
async function lerListaPrivada(): Promise<ReadonlySet<string>> {
  return lerListaSafetechMaterializada();
}
export async function escopoSafetech(): Promise<ReadonlySet<string> | null> {
  const store = await cookies();
  const token = store.get("kidy_session")?.value;
  const u = token ? await validarToken(token) : null;
  if (!u) throw new Error("Sessao invalida para consultar carteira");
  if (adminSafetech(u) && store.get(COOKIE_SAFETECH)?.value !== "safetech") return null;
  return lerListaPrivada();
}
export function codigoNoEscopoSafetech(escopo: ReadonlySet<string> | null, valor: unknown): boolean {
  return escopo === null || escopo.has(codigo(valor));
}
export async function clienteSafetechPermitido(valor: unknown): Promise<boolean> {
  return codigoNoEscopoSafetech(await escopoSafetech(), valor);
}
export async function carregarCarteiraSafetech(): ReturnType<typeof carregarCarteira2027> {
  const escopo = await escopoSafetech();
  const base = await carregarCarteira2027();
  if (escopo === null) return base;
  const clientes = base.clientes.filter(c => codigoNoEscopoSafetech(escopo, c.codigoCliente));
  const contagem = (f: (c: ClienteCarteira) => boolean) => clientes.filter(f).length;
  // Nao reutilizar totais agregados da carteira integral no modo restrito.
  const resumo = {
    referencia: base.resumo.referencia,
    corte24Meses: base.resumo.corte24Meses,
    fonte: base.resumo.fonte,
    statusValidacao: base.resumo.statusValidacao,
    totalClientes: clientes.length,
    gruposDistintos: new Set(clientes.map(c => String(c.grupoCliente || "").trim().toUpperCase()).filter(Boolean)).size,
    ativa: contagem(c => c.situacao === "ATIVA"),
    reativacao: contagem(c => c.situacao === "REATIVACAO"),
    pendenteQualificacao: contagem(c => c.situacao === "PENDENTE_QUALIFICACAO"),
    faixas: { meses25a36: contagem(c => c.faixa === "25_A_36_MESES"), meses37a60: contagem(c => c.faixa === "37_A_60_MESES"), acima60: contagem(c => c.faixa === "ACIMA_60_MESES") },
    bloqueados: contagem(c => c.bloqueadoFinanceiro),
    comLimiteDisponivel: contagem(c => c.limiteDisponivel > 0),
    multiplosRepresentantes: contagem(c => (c.representantes || []).length > 1),
    cadastroDivergente: contagem(c => (c.flags || []).includes("CADASTRO_A_VALIDAR")),
  };
  return { clientes, resumo };
}
