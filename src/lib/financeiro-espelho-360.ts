import "server-only";
import { supabase } from "./supabase";

type Financeiro360 = {
  limite: number;
  bloqueio: string;
};

const PAGINA = 1000;
const PARALELISMO = 3;
const MAX_IDADE_HORAS = 24;

export async function carregarFinanceiroEspelho360():
  Promise<Map<string, Financeiro360>> {

  const inicio = performance.now();

  const { data: lote, error: erroLote } = await supabase
    .from("kidy_360_financeiro_espelho_lotes")
    .select("lote_id,criado_em,validado_em,status,total_clientes,arquivo_sha256")
    .eq("status", "VALIDADO")
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (erroLote || !lote) {
    throw new Error(
      erroLote?.message || "Espelho financeiro indisponivel."
    );
  }

  const total = Number(lote.total_clientes);

  if (!Number.isSafeInteger(total) ||
      total < 15000 || total > 30000) {
    throw new Error("Contagem financeira suspeita.");
  }

  if (!/^[a-f0-9]{64}$/i.test(
      String(lote.arquivo_sha256 ?? ""))) {
    throw new Error("SHA256 financeiro invalido.");
  }

  const referencia = Date.parse(
    String(lote.validado_em || lote.criado_em)
  );

  const idade = Date.now() - referencia;

  if (!Number.isFinite(referencia) ||
      idade < -300000 ||
      idade > MAX_IDADE_HORAS * 3600000) {
    throw new Error("Espelho financeiro desatualizado.");
  }

  const { count, error: erroCount } = await supabase
    .from("kidy_360_financeiro_espelho_clientes")
    .select("codigo_cliente", {
      count: "exact",
      head: true
    })
    .eq("lote_id", lote.lote_id);

  if (erroCount || count !== total) {
    throw new Error("Contagem financeira divergente.");
  }

  const resultado = new Map<string, Financeiro360>();

  const paginas = Math.ceil(total / PAGINA);

  for (let base = 0; base < paginas; base += PARALELISMO) {

    const indices = Array.from({
      length: Math.min(PARALELISMO, paginas - base)
    }, (_, i) => base + i);

    const respostas = await Promise.all(
      indices.map(async indice => {

        const inicio = indice * PAGINA;
        const fim = Math.min(inicio + PAGINA, total) - 1;

        const { data, error } = await supabase
          .from("kidy_360_financeiro_espelho_clientes")
          .select("codigo_cliente,limite_disponivel,bloqueio")
          .eq("lote_id", lote.lote_id)
          .order("codigo_cliente", { ascending: true })
          .range(inicio, fim);

        if (error || !data ||
            data.length !== fim - inicio + 1) {
          throw new Error(
            "Pagina financeira incompleta: " + indice
          );
        }

        return data;
      })
    );

    for (const pagina of respostas) {
      for (const linha of pagina) {

        const codigo = String(linha.codigo_cliente ?? "")
          .trim().replace(/\.0+$/, "");

        const limite = Number(linha.limite_disponivel);

        if (!codigo ||
            linha.limite_disponivel == null ||
            !Number.isFinite(limite) ||
            resultado.has(codigo)) {
          throw new Error("Registro financeiro inconsistente.");
        }

        resultado.set(codigo, {
          limite,
          bloqueio: String(linha.bloqueio ?? "")
        });
      }
    }
  }

  if (resultado.size !== total) {
    throw new Error("Espelho financeiro incompleto.");
  }

  console.log(
    "[FINANCEIRO360 ESPELHO]",
    "Clientes:", resultado.size,
    "| IdadeHoras:", Math.round(idade / 360000) / 10,
    "| TempoMs:", Math.round(performance.now() - inicio)
  );

  return resultado;
}