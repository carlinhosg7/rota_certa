import "server-only";
import crypto from "node:crypto";
import zlib from "node:zlib";

import { supabase } from "./supabase";
import { listarClientesExcluidos } from "./clientes-excluidos";

import type {
  ProdutoAutorizado,
  NomeReferencia
} from "./comercial-data";

const BUCKET = "kidy-carteira-v5-interna";
const PONTEIRO = "diag360/ativo.json";

const MAX_IDADE_MS = 24 * 3600000;
const CACHE_MS = 60000;

type Carteira = {
  codigo: string;
  razao: string;
  rep: string;
  sup: string;
  cidade: string;
  uf: string;
  cityKey: string;
  limite: number;
  bloqueio: string;
};

type Financeiro = {
  limite: number;
  bloqueio: string;
};

type Snapshot = {
  schema: number;
  criadoEm: string;
  carteira: Carteira[];
  financeiro: [string, Financeiro][];
  produtosAutorizados: ProdutoAutorizado[];
  nomesReferencias: NomeReferencia[];
};

let cache: {
  snapshot: Snapshot;
  carregadoEm: number;
} | null = null;

let carregando: Promise<Snapshot> | null = null;

function validarIdade(data: string) {

  const idade = Date.now() - Date.parse(data);

  if (
    !Number.isFinite(idade) ||
    idade < -300000 ||
    idade > MAX_IDADE_MS
  ) {
    throw new Error("Snapshot DIAG360 fora da validade.");
  }
}

async function baixarSnapshot(): Promise<Snapshot> {

  const inicio = performance.now();

  const storage = supabase.storage.from(BUCKET);

  const { data: arquivoPonteiro, error: erroPonteiro } =
    await storage.download(PONTEIRO);

  if (erroPonteiro || !arquivoPonteiro) {
    throw new Error("Ponteiro DIAG360 indisponivel.");
  }

  const p = JSON.parse(await arquivoPonteiro.text());

  if (
    p.schema !== 1 ||
    !/^[a-f0-9]{64}$/.test(String(p.sha256)) ||
    p.arquivo !== `diag360/versao-${p.sha256}.json.gz` ||
    !Number.isSafeInteger(p.bytes) ||
    p.bytes <= 0 ||
    p.bytes > 10000000
  ) {
    throw new Error("Ponteiro DIAG360 invalido.");
  }

  validarIdade(p.criadoEm);

  const { data, error } = await storage.download(p.arquivo);

  if (error || !data) {
    throw new Error("Snapshot DIAG360 indisponivel.");
  }

  const buffer = Buffer.from(await data.arrayBuffer());

  if (buffer.length !== p.bytes) {
    throw new Error("Tamanho do snapshot divergente.");
  }

  const sha = crypto.createHash("sha256")
    .update(buffer)
    .digest("hex");

  if (sha !== p.sha256) {
    throw new Error("SHA256 DIAG360 divergente.");
  }

  const snapshot: Snapshot = JSON.parse(
    zlib.gunzipSync(buffer, {
      maxOutputLength: 50000000
    }).toString("utf8")
  );

  if (
    snapshot.schema !== 1 ||
    snapshot.criadoEm !== p.criadoEm ||
    !Array.isArray(snapshot.carteira) ||
    !Array.isArray(snapshot.financeiro) ||
    !Array.isArray(snapshot.produtosAutorizados) ||
    !Array.isArray(snapshot.nomesReferencias) ||
    snapshot.carteira.length !== p.carteira ||
    snapshot.financeiro.length !== p.financeiro ||
    snapshot.produtosAutorizados.length !== p.produtos ||
    snapshot.nomesReferencias.length !== p.referencias ||
    snapshot.carteira.length < 15000 ||
    snapshot.financeiro.length < 15000 ||
    snapshot.produtosAutorizados.length < 1000 ||
    snapshot.nomesReferencias.length < 500
  ) {
    throw new Error("Estrutura DIAG360 inconsistente.");
  }

  const chaves = new Set(
    snapshot.carteira.map(c => `${c.codigo}|${c.rep}`)
  );

  if (chaves.size !== snapshot.carteira.length) {
    throw new Error("Carteira materializada duplicada.");
  }

  if (
    new Map(snapshot.financeiro).size !==
    snapshot.financeiro.length
  ) {
    throw new Error("Financeiro materializado duplicado.");
  }

  validarIdade(snapshot.criadoEm);

  cache = {
    snapshot,
    carregadoEm: Date.now()
  };

  console.log(
    "[DIAG360 MATERIALIZADO] Consulta fria:",
    Math.round(performance.now() - inicio),
    "ms"
  );

  return snapshot;
}

async function obterSnapshot(): Promise<Snapshot> {

  if (
    cache &&
    Date.now() - cache.carregadoEm < CACHE_MS
  ) {
    validarIdade(cache.snapshot.criadoEm);

    console.log("[DIAG360 MATERIALIZADO] Cache em memoria");

    return cache.snapshot;
  }

  if (!carregando) {
    carregando = baixarSnapshot().finally(() => {
      carregando = null;
    });
  }

  return carregando;
}

export async function carregarDiag360Materializado() {

  const inicio = performance.now();

  const [snapshot, excluidos] = await Promise.all([
    obterSnapshot(),
    listarClientesExcluidos()
  ]);

  // Copias independentes para evitar mutacao do cache
  // pelas normalizacoes realizadas durante as consultas.

  const carteira = snapshot.carteira
    .filter(c => !excluidos.has(
      String(c.codigo).trim().replace(/\.0+$/, "")
    ))
    .map(c => ({ ...c }));

  const financeiro = new Map(
    snapshot.financeiro.map(([codigo, f]) =>
      [codigo, { ...f }] as [string, Financeiro]
    )
  );

  const produtosAutorizados =
    snapshot.produtosAutorizados.map(p => ({ ...p }));

  const nomesReferencias =
    snapshot.nomesReferencias.map(r => ({ ...r }));

  console.log(
    "[DIAG360 MATERIALIZADO] Total:",
    Math.round(performance.now() - inicio),
    "ms",
    "| Carteira:", carteira.length,
    "| Financeiro:", financeiro.size
  );

  return {
    carteira,
    financeiro,
    produtosAutorizados,
    nomesReferencias
  };
}