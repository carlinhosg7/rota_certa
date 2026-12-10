import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";

import {
  carregarBasesLeves360
} from "../src/lib/comercial-data";

async function main() {

  process.env.KIDY_CARTEIRA_ESPELHO = "0";
  process.env.KIDY_FINANCEIRO_ESPELHO = "0";

  console.log("=== MATERIALIZACAO OFICIAL DIAG360 ===");
  console.log("ORIGEM: FUNCOES OFICIAIS DO SALES");

  const inicio = performance.now();

  const bases = await carregarBasesLeves360();

  if (bases.carteira.length < 15000) {
    throw new Error("Carteira incompleta.");
  }

  if (bases.financeiro.size < 15000) {
    throw new Error("Financeiro incompleto.");
  }

  if (bases.produtosAutorizados.length < 1000) {
    throw new Error("Produtos incompletos.");
  }

  if (bases.nomesReferencias.length < 500) {
    throw new Error("Referencias incompletas.");
  }

  const chaves = new Set(
    bases.carteira.map(c => `${c.codigo}|${c.rep}`)
  );

  if (chaves.size !== bases.carteira.length) {
    throw new Error("Carteira com duplicidades.");
  }

  const snapshot = {
    schema: 1,
    criadoEm: new Date().toISOString(),

    carteira: bases.carteira,

    financeiro: [...bases.financeiro.entries()],

    produtosAutorizados: bases.produtosAutorizados,

    nomesReferencias: bases.nomesReferencias
  };

  const texto = JSON.stringify(snapshot);

  const comprimido = zlib.gzipSync(
    Buffer.from(texto, "utf8"),
    { level: 6 }
  );

  const pasta = "D:\\KIDY_DIAG360_MATERIALIZADO";

  fs.mkdirSync(pasta, { recursive: true });

  const arquivo = path.join(
    pasta,
    "diag360-" + Date.now() + ".json.gz"
  );

  fs.writeFileSync(arquivo, comprimido);

  const inicioLeitura = performance.now();

  const leitura = zlib.gunzipSync(
    fs.readFileSync(arquivo)
  ).toString("utf8");

  if (leitura !== texto) {
    throw new Error("Snapshot divergente.");
  }

  const recuperado = JSON.parse(leitura);

  const financeiroRecuperado = new Map(
    recuperado.financeiro
  );

  if (
    financeiroRecuperado.size !==
    bases.financeiro.size
  ) {
    throw new Error("Financeiro divergente.");
  }

  const sha256 = crypto
    .createHash("sha256")
    .update(comprimido)
    .digest("hex");

  const relatorio = {
    status: "VALIDADO",
    arquivo,
    sha256,
    criadoEm: snapshot.criadoEm,
    carteira: bases.carteira.length,
    financeiro: bases.financeiro.size,
    produtos: bases.produtosAutorizados.length,
    referencias: bases.nomesReferencias.length,
    bytesOriginal: Buffer.byteLength(texto),
    bytesComprimidos: comprimido.length,
    tempoLeituraLocalMs: Math.round(
      performance.now() - inicioLeitura
    ),
    tempoGeracaoMs: Math.round(
      performance.now() - inicio
    ),
    divergenciasSerializacao: 0
  };

  fs.writeFileSync(
    path.join(pasta, "ULTIMA_VALIDACAO.json"),
    JSON.stringify(relatorio, null, 2)
  );

  console.log(JSON.stringify(relatorio, null, 2));

  console.log("=== SNAPSHOT OFICIAL VALIDADO ===");
  console.log("SEM UPLOAD AO SUPABASE");
  console.log("SEM PUSH OU DEPLOY");

}

main().catch(e => {
  console.error("FALHA:", e.message);
  process.exitCode = 1;
});