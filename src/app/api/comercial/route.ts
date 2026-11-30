import { carregarMapaRepresentantes, normalizarRepresentante } from "@/lib/representantes-oficiais";
import { representantesPermitidos, regionaisPermitidas } from "@/lib/escopo-acesso";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { validarToken } from "@/lib/auth";

import {
  getData,
  MAPA_SUPERVISORES,
  resumirClientes,
  sugerirRota,
} from "@/lib/comercial-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    // =========================================================
    // AUTENTICAÇÃO
    // =========================================================

    const token = (await cookies()).get("kidy_session")?.value;

    if (!token) {
      return NextResponse.json(
        { erro: "Não autenticado" },
        { status: 401 }
      );
    }

    const u: any = await validarToken(token);

    if (!u) {
      return NextResponse.json(
        { erro: "Sessão inválida" },
        { status: 401 }
      );
    }

    // Permissoes reais do usuario autenticado.
    const perfilSessao = String(u.perfil || "").toUpperCase();
    const ehRepresentante = ["REPRESENTANTE", "REP"].includes(perfilSessao);

    let repOficialSessao = "";
    let supervisorOficialSessao = "";

    if (ehRepresentante) {
      const mapa = await carregarMapaRepresentantes();
      const login = String(
        u.codigo_representante || u.usuario || ""
      ).trim().replace(/\.0+$/, "");

      const oficial = normalizarRepresentante(login, mapa);
      const cadastro = mapa.cadastro.get(oficial.codigo);

      if (!cadastro?.ativo || !oficial.supervisor) {
        return NextResponse.json(
          { erro: "Representante sem cadastro ou supervisor oficial" },
          { status: 403 }
        );
      }

      repOficialSessao = oficial.codigo;
      supervisorOficialSessao = String(oficial.supervisor);
    }

    const repsEscopo = ehRepresentante
      ? [repOficialSessao]
      : await representantesPermitidos(u);

    const supsEscopo = ehRepresentante
      ? new Set([supervisorOficialSessao])
      : await regionaisPermitidas(u);

    // =========================================================
    // BASES
    // =========================================================

    // =========================================================
    // CARREGAMENTO INICIAL LEVE
    // =========================================================

    const supInicial = req.nextUrl.searchParams.get("supervisor") || "";
    const repInicial = req.nextUrl.searchParams.get("representante") || "";

    if (supInicial && supsEscopo !== null && !supsEscopo.has(supInicial)) {
      return NextResponse.json(
        { erro: "Supervisor fora do seu acesso" },
        { status: 403 }
      );
    }

    if (!repInicial) {
      // Resposta inicial: apenas filtros oficiais, sem Excel ou Parquets.
      const mapaRepresentantes = await carregarMapaRepresentantes();
      const perfilInicial = String(u.perfil || "").toUpperCase();
      const repLoginInicial = repOficialSessao || String(u.codigo_representante || u.usuario || "").trim();

      const cadastroPermitido = [
        ...mapaRepresentantes.cadastro.values()
      ].filter((r) => {
        if (!r.ativo) return false;
        if (
          repsEscopo !== null &&
          !repsEscopo.includes(String(r.codigo_rep))
        ) return false;
        if (
          supsEscopo !== null &&
          !supsEscopo.has(String(r.codigo_supervisor ?? ""))
        ) return false;

        if (perfilInicial === "REPRESENTANTE") {
          return r.codigo_rep === repLoginInicial;
        }

        return true;
      });

      const supervisores = [
        ...new Set(
          cadastroPermitido
            .map((r) => r.codigo_supervisor)
            .filter((s): s is string => Boolean(s))
        ),
      ]
        .sort()
        .map((codigo) => ({
          codigo,
          nome: MAPA_SUPERVISORES[codigo] || codigo,
          label: MAPA_SUPERVISORES[codigo]
            ? `${codigo} - ${MAPA_SUPERVISORES[codigo]}`
            : codigo,
        }));

      const representantes = cadastroPermitido
        .filter((r) => r.codigo_supervisor === supInicial)
        .map((r) => r.codigo_rep)
        .sort((a, b) =>
          a.localeCompare(b, "pt-BR", { numeric: true })
        );
      return NextResponse.json({
        supervisores,
        representantes,
        cidades: [],
        kpis: {
          clientes: 0,
          vermelhos: 0,
          amarelos: 0,
          verdes: 0,
        },
        clientes: [],
        rota: [],
        raio: 120,
        cidadeBase: null,
        cidadeClientes: null,
        perfil: perfilInicial,
      });
    }
    // Fase 3: preview LOCAL somente, depois da autenticacao e verificacao oficial de escopo.
    if (process.env.KIDY_SI_CACHE_PREVIEW === "1") {
      const supCache = req.nextUrl.searchParams.get("supervisor") || "";
      const repCache = req.nextUrl.searchParams.get("representante") || "";
      const mapaCacheOficial = await carregarMapaRepresentantes();
      const cadastroCache = [...mapaCacheOficial.cadastro.values()].filter(r =>
        r.ativo &&
        (repsEscopo === null || repsEscopo.includes(String(r.codigo_rep))) &&
        (supsEscopo === null || supsEscopo.has(String(r.codigo_supervisor ?? ""))) &&
        (!ehRepresentante || String(r.codigo_rep) === repOficialSessao)
      );
      const selecionadoCache = cadastroCache.find(r =>
        String(r.codigo_rep) === repCache && String(r.codigo_supervisor) === supCache
      );
      if (!selecionadoCache) {
        return NextResponse.json({erro:"Representante fora da regional ou do seu acesso"},{status:403});
      }
      const { lerMapaCachePreview } = await import("@/lib/kidy-si-cache-leitura");
      let cache = null;
      try {
        cache = await lerMapaCachePreview(repCache, supCache);
      } catch (erro) {
        console.error("[SI CACHE] Mapa nao disponivel; usando fonte original:", erro);
      }
      if (cache) {
        const { montarMapaCachePreview } = await import("@/lib/kidy-si-mapa-resposta");
        const supervisores = [...new Set(cadastroCache.map(r=>r.codigo_supervisor).filter((s): s is string => Boolean(s)))].sort().map(codigo=>({
          codigo, nome:MAPA_SUPERVISORES[codigo] || codigo,
          label:MAPA_SUPERVISORES[codigo] ? `${codigo} - ${MAPA_SUPERVISORES[codigo]}` : codigo,
        }));
        const representantes = cadastroCache.filter(r=>r.codigo_supervisor===supCache).map(r=>r.codigo_rep).sort((a,b)=>a.localeCompare(b,"pt-BR",{numeric:true}));
        const raioParam = Number(req.nextUrl.searchParams.get("raio") || "120");
        const raio = Number.isFinite(raioParam) && raioParam>0 ? raioParam:120;
        return NextResponse.json(montarMapaCachePreview({
          rep:repCache, cidade:req.nextUrl.searchParams.get("cidade") || "",
          clientesCidade:req.nextUrl.searchParams.get("clientesCidade") || "",
          raio, perfil:perfilSessao, supervisores, representantes,
          resumo:cache.clientes, municipios:cache.municipios,
        }));
      }
      console.warn(`[SI CACHE] Representante ${repCache} sem resumo materializado; consulta original preservada.`);
    }
    const { carteira, vendas, municipios, nomesReferencias } = await getData();

    const perfil = String(u.perfil || "").toUpperCase();

    const repLogin = repOficialSessao || String(u.codigo_representante || u.usuario || "").trim();

    let c = carteira;
    let v = vendas;

    // =========================================================
    // SEGURANÇA POR REPRESENTANTE
    // =========================================================

    if (perfil === "REPRESENTANTE") {
      c = c.filter((x) => x.rep === repLogin);
      v = v.filter((x) => x.rep === repLogin);
    }

    // =========================================================
    // PARÂMETROS
    // =========================================================

    const sup = req.nextUrl.searchParams.get("supervisor") || "";
    const rep = req.nextUrl.searchParams.get("representante") || "";
    const cidade = req.nextUrl.searchParams.get("cidade") || "";

    // Cidade clicada no mapa/card.
    // NÃO altera a cidade-base usada para calcular a rota.
    const clientesCidade =
      req.nextUrl.searchParams.get("clientesCidade") || "";

    const raioParam = Number(
      req.nextUrl.searchParams.get("raio") || "120"
    );

    const raio =
      Number.isFinite(raioParam) && raioParam > 0
        ? raioParam
        : 120;

    // =========================================================
    // SUPERVISORES
    // =========================================================

    // =========================================================
    // FILTROS OFICIAIS EM TODAS AS REQUISICOES
    // =========================================================

    const mapaFiltros = await carregarMapaRepresentantes();

    const cadastroOficial = [
      ...mapaFiltros.cadastro.values()
    ].filter((r) => {
      if (!r.ativo) return false;
        if (
          repsEscopo !== null &&
          !repsEscopo.includes(String(r.codigo_rep))
        ) return false;
        if (
          supsEscopo !== null &&
          !supsEscopo.has(String(r.codigo_supervisor ?? ""))
        ) return false;

      if (perfil === "REPRESENTANTE") {
        return r.codigo_rep === repLogin;
      }

      return true;
    });

    const supervisors = [
      ...new Set(
        cadastroOficial
          .map((r) => r.codigo_supervisor)
          .filter((s): s is string => Boolean(s))
      )
    ]
      .sort()
      .map((codigo) => ({
        codigo,
        nome: MAPA_SUPERVISORES[codigo] || codigo,
        label: MAPA_SUPERVISORES[codigo]
          ? `${codigo} - ${MAPA_SUPERVISORES[codigo]}`
          : codigo,
      }));

    const reps = cadastroOficial
      .filter((r) => r.codigo_supervisor === sup)
      .map((r) => r.codigo_rep)
      .sort((a, b) =>
        a.localeCompare(b, "pt-BR", { numeric: true })
      );

    // Validar a selecao antes de consultar clientes.
    if (sup && supsEscopo !== null && !supsEscopo.has(sup)) {
      return NextResponse.json(
        { erro: "Supervisor fora do seu acesso" },
        { status: 403 }
      );
    }

    if (
      rep &&
      !cadastroOficial.some(r =>
        String(r.codigo_rep) === rep &&
        (!sup || String(r.codigo_supervisor) === sup)
      )
    ) {
      return NextResponse.json(
        { erro: "Representante fora da regional ou do seu acesso" },
        { status: 403 }
      );
    }

    const cSup = sup ? c.filter((x) => x.sup === sup) : [];
    // =========================================================
    // CARTEIRA DO REPRESENTANTE
    // =========================================================

    const cRep = rep ? cSup.filter((x) => x.rep === rep) : [];
    const vRep = rep ? v.filter((x) => x.rep === rep) : [];

    // =========================================================
    // RESUMO DOS CLIENTES
    // =========================================================

    const resumo = rep ? resumirClientes(cRep, vRep, nomesReferencias) : [];

    // =========================================================
    // CIDADES DA CARTEIRA
    // =========================================================

    const cidades = [...new Set(resumo.map((x) => x.cityKey))].sort();

    // =========================================================
    // KPIs DA CIDADE-BASE
    // =========================================================

    // Os cards superiores continuam representando a cidade-base.
    const selecionadosBase = cidade
      ? resumo.filter((x) => x.cityKey === cidade)
      : resumo;

    const kpis = {
      clientes: selecionadosBase.length,
      vermelhos: selecionadosBase.filter((x) =>
        x.status.startsWith("🔴")
      ).length,
      amarelos: selecionadosBase.filter((x) =>
        x.status.startsWith("🟡")
      ).length,
      verdes: selecionadosBase.filter((x) =>
        x.status.startsWith("🟢")
      ).length,
    };

    // =========================================================
    // CLIENTES EXIBIDOS
    // =========================================================

    // Se o usuário clicou em uma etapa da rota, mostramos os clientes
    // daquela cidade. Caso contrário, mostramos a cidade-base.
    const cidadeParaClientes = clientesCidade || cidade;

    const selecionadosClientes = cidadeParaClientes
      ? resumo.filter((x) => x.cityKey === cidadeParaClientes)
      : resumo;

    const clientes = selecionadosClientes
      .sort(
        (a, b) =>
          b.prioridade - a.prioridade ||
          b.diasSemCompra - a.diasSemCompra
      )
      .slice(0, 1000)
      .map((x) => ({
        codigo: x.codigo,
        razao: x.razao,
        cidade: x.cidade,
        uf: x.uf,
        status: x.status,
        diasSemCompra: x.diasSemCompra,
        ultimaCompra: x.ultimaCompra
          ?.toISOString()
          .slice(0, 10),
        limite: x.limite,
        bloqueio: x.bloqueio,
        temReposicao: x.temReposicao,
        qtdReposicoes: x.qtdReposicoes,
        temCampanhaReposicao: x.temCampanhaReposicao,
        qtdReposicoesCampanha: x.qtdReposicoesCampanha,
        reposicoes: x.reposicoes.slice(0, 20).map((r) => ({
          referencia: r.referencia,
          nome: r.nome,
          ultimaCompra: r.ultimaCompra.toISOString().slice(0, 10),
          diasSemCompra: r.diasSemCompra,
          campanha: r.campanha,
        })),
      }));

    // =========================================================
    // VENDA MAIS+ / ROTA COMERCIAL
    // =========================================================

    let rota: any[] = [];

    if (rep && cidade && municipios.length) {
      rota = sugerirRota(
        cidade,
        rep,
        cRep,
        vRep,
        municipios,
        nomesReferencias,
        8,
        raio
      ).map((r, index) => ({
        ordem: r.sequencia ?? index + 1,
        cidade: r.cidade,
        uf: r.uf,
        cityKey: r.cityKey,
        lat: r.lat,
        lon: r.lon,

        distanciaKm:
          Math.round(r.distanciaKm * 10) / 10,

        distanciaAnteriorKm:
          Math.round((r.distanciaAnteriorKm ?? 0) * 10) / 10,

        distanciaAcumuladaKm:
          Math.round((r.distanciaAcumuladaKm ?? 0) * 10) / 10,

        clientes: r.clientes,
        vermelhos: r.vermelhos,
        amarelos: r.amarelos,
        verdes: r.verdes,
        clientesReposicao: r.clientesReposicao,
        referenciasReposicao: r.referenciasReposicao,
        clientesCampanha: r.clientesCampanha,
        referenciasCampanha: r.referenciasCampanha,

        diasSemCompraMedio:
          Math.round(r.diasSemCompraMedio),

        limiteTotal:
          Math.round(r.limiteTotal * 100) / 100,

        score:
          Math.round(r.score * 10000) / 10000,
      }));
    }

    // =========================================================
    // RESPOSTA
    // =========================================================

    return NextResponse.json({
      supervisores: supervisors,
      representantes: reps,
      cidades,
      kpis,
      clientes,
      rota,
      raio,
      cidadeBase: cidade || null,
      cidadeClientes: cidadeParaClientes || null,
      perfil,
    });
  } catch (e: any) {
    console.error("[API COMERCIAL]", e);

    return NextResponse.json(
      {
        erro:
          e?.message ||
          "Erro ao carregar base comercial",
      },
      { status: 500 }
    );
  }
}
