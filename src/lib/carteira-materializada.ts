import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import type { ClienteCarteira } from "./carteira-2027-data";

const BUCKET = "kidy-carteira-v5-interna";
const PONTEIRO = "ativo-v1.json";
const PROJETO = "cyebiaifwyyikhskuoug.supabase.co";
const MAX_IDADE = 36 * 3600000;
const TTL = 60_000;
const cod = (v: unknown) => String(v ?? "").trim().replace(/\.0+$/, "");
type Carteira = { clientes: ClienteCarteira[]; resumo: Record<string, unknown> };
type Ponteiro = { schema: 1; arquivo: string; anterior?: string; sha256: string; verificadoEm: string; referencia: string; total: number; safetech: string[] };
let ponteiroCache: { expira: number; valor: Ponteiro } | undefined;
let ponteiroPendente: Promise<Ponteiro> | undefined;
let carteiraCache: { arquivo: string; valor: Carteira } | undefined;
let carteiraPendente: { arquivo: string; promise: Promise<Carteira> } | undefined;

function clienteStorage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const chave = process.env.SUPABASE_SECRET_KEY || "";
  if (!url || new URL(url).hostname !== PROJETO || !chave) throw Error("Materializacao V5: credenciais/projeto invalidos");
  return createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(45_000) }) },
  });
}
function listaValida(v: unknown): v is string[] {
  return Array.isArray(v) && v.length === 11512 && new Set(v).size === 11512 && v.every(x => typeof x === "string" && /^\d+$/.test(x));
}
function nomeValido(v: unknown): v is string { return typeof v === "string" && /^versao-[a-f0-9-]{36}\.json\.gz$/.test(v); }
function validarPonteiro(x: unknown, exigirFrescor = true): Ponteiro {
  const p = x as Ponteiro;
  if (!p || p.schema !== 1 || !nomeValido(p.arquivo) || (p.anterior && !nomeValido(p.anterior)) || !/^[a-f0-9]{64}$/.test(p.sha256) || !/^\d{4}-\d{2}-\d{2}$/.test(p.referencia) || !Number.isSafeInteger(p.total) || p.total < 10000 || !listaValida(p.safetech)) throw Error("Materializacao V5: ponteiro invalido");
  const t = Date.parse(p.verificadoEm);
  if (!Number.isFinite(t) || t > Date.now() + 60_000 || (exigirFrescor && Date.now() - t > MAX_IDADE)) throw Error("Materializacao V5: ultima versao fora da validade; execute a atualizacao local");
  return p;
}
async function baixar(arquivo: string): Promise<Buffer> {
  const { data, error } = await clienteStorage().storage.from(BUCKET).download(arquivo);
  if (error || !data) throw Error(`Materializacao V5: leitura privada falhou (${error?.message || "sem dados"})`);
  return Buffer.from(await data.arrayBuffer());
}
async function lerPonteiro(): Promise<Ponteiro> {
  if (ponteiroCache && ponteiroCache.expira > Date.now()) return validarPonteiro(ponteiroCache.valor);
  if (!ponteiroPendente) ponteiroPendente = (async () => {
    const inicio = Date.now();
    const p = validarPonteiro(JSON.parse((await baixar(PONTEIRO)).toString("utf8")));
    ponteiroCache = { valor: p, expira: Date.now() + TTL };
    console.info(`[CARTEIRA MATERIALIZADA V5] ponteiro ${Date.now() - inicio}ms referencia=${p.referencia}`);
    return p;
  })().finally(() => { ponteiroPendente = undefined; });
  return ponteiroPendente;
}
function validarCarteira(c: Carteira, total?: number) {
  if (!c || !Array.isArray(c.clientes) || c.clientes.length < 10000 || !c.resumo || typeof c.resumo !== "object" || (total !== undefined && total !== c.clientes.length)) throw Error("Materializacao V5: carteira incompleta");
  const ids = c.clientes.map(v => cod(v.codigoCliente));
  if (ids.some(x => !/^\d+$/.test(x)) || new Set(ids).size !== ids.length) throw Error("Materializacao V5: codigos invalidos/duplicados");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(c.resumo.referenciaRegraGruposV5 ?? ""))) throw Error("Materializacao V5: classificacao V5 nao executada");
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export async function lerListaSafetechMaterializada(): Promise<ReadonlySet<string>> {
  return new Set((await lerPonteiro()).safetech);
}
export async function lerCarteiraMaterializada(): Promise<Carteira> {
  const p = await lerPonteiro();
  if (carteiraCache?.arquivo === p.arquivo) return carteiraCache.valor;
  if (carteiraPendente?.arquivo === p.arquivo) return carteiraPendente.promise;
  const promise = (async () => {
    const inicio = Date.now();
    const bytes = await baixar(p.arquivo);
    if (sha(bytes) !== p.sha256) throw Error("Materializacao V5: SHA256 divergente");
    const c = JSON.parse(gunzipSync(bytes, { maxOutputLength: 128 * 1024 * 1024 }).toString("utf8")) as Carteira;
    validarCarteira(c, p.total);
    if (String(c.resumo.referenciaRegraGruposV5) !== p.referencia) throw Error("Materializacao V5: referencia divergente");
    carteiraCache = { arquivo: p.arquivo, valor: c };
    console.info(`[CARTEIRA MATERIALIZADA V5] ${c.clientes.length} clientes; ${bytes.length} bytes; leitura ${Date.now() - inicio}ms`);
    return c;
  })();
  carteiraPendente = { arquivo: p.arquivo, promise };
  try { return await promise; } finally { if (carteiraPendente?.promise === promise) carteiraPendente = undefined; }
}

// Uso exclusivo do materializador local. Nenhuma rota publica chama esta funcao.
export async function gravarCarteiraMaterializada(carteira: Carteira, safetech: string[]) {
  if (process.platform !== "win32" || process.env.KIDY_MATERIALIZAR_V5_LOCAL !== "1") throw Error("Materializacao V5: escrita permitida somente no worker Windows local");
  validarCarteira(carteira);
  if (!listaValida(safetech)) throw Error("Materializacao V5: SAFETECH invalida");
  const sb = clienteStorage();
  const { data: buckets, error: erroBuckets } = await sb.storage.listBuckets();
  if (erroBuckets || !buckets) throw Error(`Materializacao V5: falha verificando buckets: ${erroBuckets?.message || "sem dados"}`);
  const existente = buckets.find(b => b.id === BUCKET);
  if (existente?.public) throw Error("Materializacao V5: bucket publico; carga recusada");
  if (!existente) {
    const { error } = await sb.storage.createBucket(BUCKET, { public: false });
    if (error) throw Error(`Materializacao V5: falha criando bucket privado: ${error.message}`);
  }
  const { data: b, error: erroBucket } = await sb.storage.getBucket(BUCKET);
  if (erroBucket || !b || b.public) throw Error("Materializacao V5: privacidade do bucket nao confirmada");
  const storage = sb.storage.from(BUCKET);
  const { data: anteriorBlob, error: erroAnterior } = await storage.download(PONTEIRO);
  let anterior: Ponteiro | undefined;
  if (anteriorBlob) anterior = validarPonteiro(JSON.parse(await anteriorBlob.text()), false);
  else if (erroAnterior) {
    // Diferenciar primeira carga de erro de acesso/rede. Nunca sobrescrever ponteiro desconhecido.
    const { data: itens, error: erroLista } = await storage.list("", { search: PONTEIRO, limit: 10 });
    if (erroLista || !itens || itens.some(i => i.name === PONTEIRO)) throw Error("Materializacao V5: ponteiro anterior nao pode ser lido");
  }
  const bytes = gzipSync(Buffer.from(JSON.stringify(carteira), "utf8"));
  const digest = sha(bytes);
  const igual = anterior?.sha256 === digest;
  const arquivo = igual && anterior ? anterior.arquivo : `versao-${randomUUID()}.json.gz`;
  const inicio = Date.now();
  if (!igual) {
    const { error } = await storage.upload(arquivo, new Uint8Array(bytes), { contentType: "application/octet-stream", upsert: false, cacheControl: "0" });
    if (error) throw Error(`Materializacao V5: upload da nova versao falhou: ${error.message}`);
  }
  // Verificacao de leitura antes de trocar o ponteiro, inclusive quando o hash nao mudou.
  if (sha(await baixar(arquivo)) !== digest) throw Error("Materializacao V5: nova versao nao conferiu apos upload");
  const p: Ponteiro = { schema: 1, arquivo, anterior: igual ? anterior?.anterior : anterior?.arquivo, sha256: digest, verificadoEm: new Date().toISOString(), referencia: String(carteira.resumo.referenciaRegraGruposV5), total: carteira.clientes.length, safetech };
  validarPonteiro(p);
  const { error } = await storage.upload(PONTEIRO, new Uint8Array(Buffer.from(JSON.stringify(p), "utf8")), { contentType: "application/json", upsert: true, cacheControl: "0" });
  if (error) throw Error(`Materializacao V5: ativacao falhou: ${error.message}`);
  const confirmado = validarPonteiro(JSON.parse((await baixar(PONTEIRO)).toString("utf8")));
  if (confirmado.arquivo !== arquivo || confirmado.sha256 !== digest || confirmado.verificadoEm !== p.verificadoEm) throw Error("Materializacao V5: ativacao nao confirmada; verificar ponteiro");
  ponteiroCache = undefined; carteiraCache = undefined;
  // Manter a versao anterior para recuperacao e nao acumular arquivos a cada ciclo.
  if (!igual && anterior?.anterior && anterior.anterior !== arquivo && anterior.anterior !== p.anterior) {
    const { error: erroLimpeza } = await storage.remove([anterior.anterior]);
    if (erroLimpeza) console.warn("[CARTEIRA MATERIALIZADA V5] versao antiga mantida");
  }
  console.info(`[CARTEIRA MATERIALIZADA V5] ATIVA ${arquivo}; ${bytes.length} bytes; ${Date.now() - inicio}ms; ${igual ? "sem alteracao de dados" : "nova versao"}`);
  return { arquivo, bytes: bytes.length, total: p.total, referencia: p.referencia, verificadoEm: p.verificadoEm, igual };
}