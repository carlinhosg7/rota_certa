import fs from "node:fs";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { supabase } from "../src/lib/supabase";

const BUCKET = "kidy-carteira-v5-interna";
const PASTA = "diag360";

const RELATORIO =
  "D:\\KIDY_DIAG360_MATERIALIZADO\\ULTIMA_VALIDACAO.json";

function sha256(buffer: Buffer) {
  return crypto.createHash("sha256")
    .update(buffer)
    .digest("hex");
}

async function main() {

  console.log("=== PUBLICACAO PRIVADA DIAG360 ===");

  const relatorio = JSON.parse(
    fs.readFileSync(RELATORIO, "utf8")
  );

  if (relatorio.status !== "VALIDADO") {
    throw new Error("Snapshot local nao validado.");
  }

  const buffer = fs.readFileSync(relatorio.arquivo);

  if (sha256(buffer) !== relatorio.sha256) {
    throw new Error("SHA256 local divergente.");
  }

  const snapshot = JSON.parse(
    zlib.gunzipSync(buffer).toString("utf8")
  );

  if (
    snapshot.schema !== 1 ||
    snapshot.carteira.length !== relatorio.carteira ||
    snapshot.financeiro.length !== relatorio.financeiro ||
    snapshot.produtosAutorizados.length !== relatorio.produtos ||
    snapshot.nomesReferencias.length !== relatorio.referencias
  ) {
    throw new Error("Estrutura local divergente.");
  }

  const idade = Date.now() - Date.parse(snapshot.criadoEm);

  if (!Number.isFinite(idade) ||
      idade < -300000 ||
      idade > 3600000) {
    throw new Error("Snapshot local fora da validade.");
  }

  const storage = supabase.storage.from(BUCKET);

  const nome =
    `${PASTA}/versao-${relatorio.sha256}.json.gz`;

  const inicio = performance.now();

  const { error: erroUpload } = await storage.upload(
    nome,
    buffer,
    {
      contentType: "application/gzip",
      cacheControl: "60",
      upsert: false
    }
  );

  if (erroUpload) {

    // Se o arquivo ja existir, a leitura e o SHA
    // abaixo precisam confirmar que e identico.

    console.log(
      "Upload retornou:", erroUpload.message
    );
  }

  const { data, error: erroDownload } =
    await storage.download(nome);

  if (erroDownload || !data) {
    throw new Error(
      "Falha na verificacao remota: " +
      erroDownload?.message
    );
  }

  const remoto = Buffer.from(
    await data.arrayBuffer()
  );

  if (sha256(remoto) !== relatorio.sha256) {
    throw new Error("SHA256 remoto divergente.");
  }

  const ponteiro = {
    schema: 1,
    arquivo: nome,
    sha256: relatorio.sha256,
    criadoEm: snapshot.criadoEm,
    bytes: remoto.length,
    carteira: relatorio.carteira,
    financeiro: relatorio.financeiro,
    produtos: relatorio.produtos,
    referencias: relatorio.referencias
  };

  const { error: erroPonteiro } =
    await storage.upload(
      `${PASTA}/ativo.json`,
      Buffer.from(JSON.stringify(ponteiro)),
      {
        contentType: "application/json",
        cacheControl: "0",
        upsert: true
      }
    );

  if (erroPonteiro) {
    throw new Error(
      "Ponteiro nao atualizado: " +
      erroPonteiro.message
    );
  }

  const { data: confirmacao, error: erroConfirmacao } =
    await storage.download(`${PASTA}/ativo.json`);

  if (erroConfirmacao || !confirmacao) {
    throw new Error("Ponteiro nao confirmado.");
  }

  const confirmado = JSON.parse(
    await confirmacao.text()
  );

  if (
    confirmado.sha256 !== ponteiro.sha256 ||
    confirmado.arquivo !== ponteiro.arquivo
  ) {
    throw new Error("Ponteiro remoto divergente.");
  }

  console.log(JSON.stringify({
    status: "VALIDADO",
    bucket: BUCKET,
    ...ponteiro,
    tempoPublicacaoMs: Math.round(
      performance.now() - inicio
    )
  }, null, 2));

  console.log("=== DIAG360 PRIVADO PUBLICADO ===");
  console.log("CARTEIRA V5 PRESERVADA");
  console.log("SEM ALTERACAO NAS TABELAS");
  console.log("SEM PUSH OU DEPLOY");

}

main().catch(e => {
  console.error("FALHA:", e.message);
  process.exitCode = 1;
});