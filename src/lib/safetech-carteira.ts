import "server-only";
import fs from "node:fs/promises";
import { cookies } from "next/headers";
import { validarToken } from "@/lib/auth";
import { carregarCarteira2027, type ClienteCarteira } from "@/lib/carteira-2027-data";

const NOME = "SAFETECH_CODIGOS_PRIVADOS.json";
const TOTAL_ESPERADO = 11512;
export const COOKIE_SAFETECH = "kidy_carteira_visao";
const codigo = (v: unknown) => String(v ?? "").trim().replace(/\.0+$/, "");
export function adminSafetech(u: Record<string, unknown> | null | undefined): boolean {
  return String(u?.usuario ?? "").trim().toLowerCase() === "admin" &&
    ["ADMIN", "ADMINISTRADOR"].includes(String(u?.perfil ?? "").trim().toUpperCase());
}
let cache: { ids: ReadonlySet<string>; expira: number } | undefined;
let pendente: Promise<ReadonlySet<string>> | undefined;
async function lerListaPrivada(): Promise<ReadonlySet<string>> {
  if (cache && cache.expira > Date.now()) return cache.ids;
  if (!pendente) pendente = (async () => {
    let bytes: Buffer;
    const local = process.env.KIDY_SAFETECH_FILE || (process.platform === "win32" ? "I:\\Meu Drive\\DADOS_SALES_INT\\SAFETECH_CODIGOS_PRIVADOS.json" : "");
    if (local) {
      bytes = await fs.readFile(/* turbopackIgnore: true */ local);
    } else {
      // Somente API autenticada do Drive. Nunca buscar esta lista no GitHub.
      const drive = require("./google-drive-data.cjs");
      const resposta = await drive.chamarAPI("listar");
      if (!Array.isArray(resposta.arquivos)) throw new Error("Catalogo SAFETECH indisponivel");
      const achados = resposta.arquivos.filter((a: { nome?: string; caminho?: string }) => a.nome === NOME && a.caminho === NOME);
      if (achados.length !== 1) throw new Error("Arquivo privado SAFETECH nao localizado ou ambiguo");
      bytes = await drive.baixarArquivo(achados[0]);
    }
    const raw: unknown = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
    if (!Array.isArray(raw)) throw new Error("Lista SAFETECH invalida");
    const valores = raw.map(codigo);
    const ids = new Set(valores);
    if (valores.length !== TOTAL_ESPERADO || ids.size !== TOTAL_ESPERADO || valores.some(x => !/^\d+$/.test(x))) throw new Error("Integridade SAFETECH invalida");
    cache = { ids, expira: Date.now() + 5 * 60 * 1000 };
    return ids;
  })().finally(() => { pendente = undefined; });
  return pendente;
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
