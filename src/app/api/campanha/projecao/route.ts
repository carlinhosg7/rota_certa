import { NextRequest, NextResponse } from "next/server";
import { GET as consultarCampanha } from "../route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Pilar = {
  chave: string;
  teto: number;
  meta: number | null;
  realizado: number | null;
  pontos: number | null;
  homologados: number;
};

type Representante = {
  codigo: string;
  nome: string;
  supervisor: string;
  pilares: Pilar[];
};

export async function GET(request: NextRequest) {
  try {

    const url = new URL(request.url);

    url.searchParams.delete("gerencial");
    url.searchParams.set("projecao", "1");

    const resposta = await consultarCampanha(
      new NextRequest(url, {
        headers: request.headers
      })
    );

    const dados = await resposta.json();

    if (!resposta.ok) {
      return NextResponse.json(
        dados,
        { status: resposta.status }
      );
    }

    if (!Array.isArray(dados.desempenho)) {
      throw Error("Desempenho individual indisponivel.");
    }

    const representantes = (
      dados.desempenho as Representante[]
    ).map(rep => {

      const indicadores = rep.pilares.map(i => ({
        chave: i.chave,
        teto: i.teto,
        meta: i.meta,
        realizado: i.realizado,
        atingimento:
          i.meta !== null &&
          i.meta > 0 &&
          i.realizado !== null
            ? 100 * i.realizado / i.meta
            : null,
        pontosProjetados: i.pontos,
        pontosHomologados: i.homologados,
        situacao:
          i.meta === null || i.meta <= 0
            ? "SEM_META"
            : i.realizado === null
              ? "SEM_REALIZADO"
              : "PROJECAO"
      }));

      return {
        codigo: rep.codigo,
        nome: rep.nome,
        supervisor: rep.supervisor,
        indicadores,
        pontosProjetados: indicadores.reduce(
          (s,i) => s + (i.pontosProjetados ?? 0), 0
        ),
        pontosHomologados: indicadores.reduce(
          (s,i) => s + i.pontosHomologados, 0
        ),
        indicadoresCalculaveis: indicadores.filter(
          i => i.pontosProjetados !== null
        ).length
      };
    });

    const grupos = new Map<string,{
      supervisor: string;
      representantes: number;
      pontosProjetados: number;
    }>();

    for (const rep of representantes) {

      const g = grupos.get(rep.supervisor) ?? {
        supervisor: rep.supervisor,
        representantes: 0,
        pontosProjetados: 0
      };

      g.representantes++;
      g.pontosProjetados += rep.pontosProjetados;

      grupos.set(rep.supervisor, g);
    }

    const aptos = representantes.filter(r =>
      r.indicadores.some(i =>
        i.meta !== null && i.meta > 0
      )
    );

    const total = representantes.reduce(
      (s,r) => s+r.pontosProjetados,0
    );

    return NextResponse.json({
      campanha: dados.campanha,
      competencia: dados.competencia,
      criterio: "CINCO_PILARES_FONTE_UNICA",
      escalaIndividualComercial: 140,
      escalaIndividualTotal: 200,
      pontuacaoConcedida: null,
      observacao:
        "Pontuacao projetada dos cinco pilares. " +
        "Homologacoes apresentadas separadamente. " +
        "Comercial com cargas mensais ativas.",
      representantes,
      supervisores: [...grupos.values()],
      resumo: {
        representantes: representantes.length,
        representantesComMeta: aptos.length,
        somaPontosIndividuais: total,
        mediaPontosPorRepresentanteComMeta:
          aptos.length ? total / aptos.length : null
      }
    });

  } catch (e) {
    console.error("[PROJECAO FONTE UNICA]", e);
    return NextResponse.json(
      { erro: "Falha ao consultar os cinco pilares." },
      { status: 500 }
    );
  }
}