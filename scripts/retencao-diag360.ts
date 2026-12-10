import { supabase } from "../src/lib/supabase";

const BUCKET = "kidy-carteira-v5-interna";
const PASTA = "diag360";
const storage = supabase.storage.from(BUCKET);

async function ponteiroAtivo() {

  const { data, error } = await storage.download(
    `${PASTA}/ativo.json`
  );

  if (error || !data) {
    throw new Error("Ponteiro ativo indisponivel.");
  }

  const p = JSON.parse(await data.text());

  if (
    p.schema !== 1 ||
    !/^[a-f0-9]{64}$/.test(String(p.sha256)) ||
    p.arquivo !==
      `${PASTA}/versao-${p.sha256}.json.gz`
  ) {
    throw new Error("Ponteiro ativo invalido.");
  }

  return p;
}

async function main() {

  const ativo = await ponteiroAtivo();

  const arquivos = [];

  for (let offset = 0;; offset += 100) {

    const { data, error } = await storage.list(
      PASTA,
      {
        limit: 100,
        offset,
        sortBy: {
          column: "created_at",
          order: "desc"
        }
      }
    );

    if (error || !data) {
      throw new Error("Falha listando snapshots.");
    }

    arquivos.push(...data);

    if (data.length < 100) break;
  }

  const versoes = arquivos.filter(a =>
    /^versao-[a-f0-9]{64}\.json\.gz$/.test(a.name)
  );

  if (!versoes.some(a =>
    `${PASTA}/${a.name}` === ativo.arquivo
  )) {
    throw new Error("Snapshot ativo nao localizado.");
  }

  if (versoes.some(a =>
    !Number.isFinite(Date.parse(a.created_at ?? ""))
  )) {
    throw new Error(
      "Data de criacao invalida; retencao cancelada."
    );
  }

  const anteriores = versoes
    .filter(a =>
      `${PASTA}/${a.name}` !== ativo.arquivo
    )
    .sort((a, b) =>
      Date.parse(b.created_at ?? "") -
      Date.parse(a.created_at ?? "")
    );

  const excluir = anteriores.slice(3)
    .filter(a => {
      const idade = Date.now() -
        Date.parse(a.created_at ?? "");

      return Number.isFinite(idade) &&
        idade > 2 * 3600000;
    })
    .map(a => `${PASTA}/${a.name}`);

  const confirmacao = await ponteiroAtivo();

  if (confirmacao.arquivo !== ativo.arquivo) {
    throw new Error(
      "Ponteiro mudou. Retencao cancelada."
    );
  }

  if (excluir.includes(confirmacao.arquivo)) {
    throw new Error("Tentativa de excluir ativo.");
  }

  if (excluir.length) {

    const { error } = await storage.remove(excluir);

    if (error) {
      throw new Error(error.message);
    }
  }

  console.log(JSON.stringify({
    status: "OK",
    modulo: "DIAG360",
    ativo: confirmacao.arquivo,
    versoesEncontradas: versoes.length,
    versoesRemovidas: excluir.length,
    versoesRestantes: versoes.length - excluir.length
  }, null, 2));

  console.log("RETENCAO DIAG360 VALIDADA");
}

main().catch(e => {
  console.error("FALHA RETENCAO:", e.message);
  process.exitCode = 1;
});