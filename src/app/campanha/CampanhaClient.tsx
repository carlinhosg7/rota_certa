"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./campanha.module.css";
import PainelDesempenho from "./PainelDesempenho";

type Indicador = {
  chave: string; titulo: string; pontos: number; representantes: number;
  metaPares: number; metaValor: number;
  realizadoPares: number | null; realizadoValor: number | null;
  percentualPares: number | null; percentualValor: number | null;
  status: string; pontosConcedidos: number; pontosProjetados?: number;
};
type OpcaoRep = { codigo: string; nome: string };
type Retorno = {
  competencia: string;
  filtros: { supervisores: string[]; representantes: OpcaoRep[] };
  indicadores: Indicador[];
  pontuacao: { concedida: number; disponivel: boolean; motivo: string };
  erro?: string;
};
type Mes = { chave: string; titulo: string; curto: string };
const MESES: Mes[] = [
  { chave: "2026-11-01", titulo: "Novembro 2026", curto: "NOV/26" },
  { chave: "2026-12-01", titulo: "Dezembro 2026", curto: "DEZ/26" },
  { chave: "2027-01-01", titulo: "Janeiro 2027", curto: "JAN/27" },
  { chave: "2027-02-01", titulo: "Fevereiro 2027", curto: "FEV/27" },
  { chave: "2027-03-01", titulo: "Março 2027", curto: "MAR/27" },
  { chave: "2027-04-01", titulo: "Abril 2027", curto: "ABR/27" },
];
const TIPOS = [
  { chave: "PRODUCAO", nome: "Entrada Produção", pontos: 60, unidade: "valor" },
  { chave: "FATURAMENTO", nome: "Faturamento", pontos: 60, unidade: "valor" },
  { chave: "KIDEX", nome: "Entrada Kidex", pontos: 20, unidade: "valor" },
  { chave: "TREINAMENTOS", nome: "Treinamentos", pontos: 30, unidade: "quantidade" },
  { chave: "REATIVACAO", nome: "Reativação", pontos: 30, unidade: "quantidade" },
] as const;
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const qtd = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const pares = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

function BarraAtingimento({
  percentual
}: {
  percentual: number | null | undefined;
}) {
  const informado =
    typeof percentual === "number" &&
    Number.isFinite(percentual);

  const valor = informado ? Math.max(0, percentual) : 0;
  const largura = Math.min(valor, 100);

  const cor = !informado
    ? "#cbd5e1"
    : valor >= 100
      ? "#168548"
      : valor >= 70
        ? "#f28c00"
        : "#e66a16";

  return (
    <div style={{
      display: "grid",
      gap: 6,
      padding: "9px 10px",
      borderRadius: 9,
      background: informado ? "#fff8ee" : "#f4f6f8",
      border: "1px solid #e5e7eb"
    }}>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap"
      }}>
        <span style={{
          fontSize: 10,
          color: "#64748b",
          fontWeight: 700
        }}>
          {!informado
            ? "Aguardando"
            : valor >= 100
              ? "Meta atingida"
              : "Atingimento"}
        </span>

        <strong style={{
          fontSize: 14,
          fontWeight: 900,
          color: informado ? cor : "#94a3b8"
        }}>
          {informado ? `${qtd.format(valor)}%` : "—"}
        </strong>
      </div>

      <div
        role={informado ? "progressbar" : undefined}
        aria-label="Atingimento da meta"
        aria-valuemin={informado ? 0 : undefined}
        aria-valuemax={informado ? 100 : undefined}
        aria-valuenow={informado ? largura : undefined}
        style={{
          height: 8,
          background: "#e2e8f0",
          borderRadius: 10,
          overflow: "hidden"
        }}
      >
        <div style={{
          height: "100%",
          width: `${largura}%`,
          background: cor,
          borderRadius: 10
        }} />
      </div>
    </div>
  );
}
function Caixa({ nome, pontos, maximo, homologado, previa = false, geral = false }: {
  nome: string; pontos: number; maximo: number; homologado: boolean; previa?: boolean; geral?: boolean;
}) {
  const mostrar = homologado || previa;
  const percentual = mostrar && maximo > 0 ? Math.max(0, Math.min(100, pontos / maximo * 100)) : 0;
  const descricao = homologado
    ? `${qtd.format(percentual)}% da pontuação homologada`
    : previa ? "Projeção parcial · não homologada" : "Aguardando realizados";
  return (
    <div className={`${styles.tankCard} ${geral ? styles.tankGeneral : ""}`}>
      <div className={styles.tankInformation}>
        <span className={styles.tankLabel}>{nome}</span>
        <strong className={styles.tankPoints}>{mostrar ? qtd.format(pontos) : "—"}<small> / {qtd.format(maximo)} pts</small></strong>
        <span className={styles.tankStatus}>{descricao}</span>
      </div>
      <div className={styles.tank} role="img" aria-label={`${nome}: ${mostrar ? `${percentual.toFixed(1)}% da pontuação projetada` : "sem pontuação disponível"}`}>
        <div className={styles.tankTicks}><span>100</span><span>75</span><span>50</span><span>25</span><span>0</span></div>
        <div className={styles.tankWater} style={{ height: `${percentual}%` }} />
      </div>
    </div>
  );
}

export default function CampanhaClient({
  podeVerPainelGerencial, podeVerDesempenho }: {
  podeVerPainelGerencial: boolean;
  podeVerDesempenho: boolean;
}) {
  const [supervisor, setSupervisor] = useState("");
  const [representante, setRepresentante] = useState("");
  const [dados, setDados] = useState<Record<string, Retorno>>({});
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [detalhes, setDetalhes] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const carregar = async () => {
      setCarregando(true);
      setErro("");
      try {
        const respostas = await Promise.all(MESES.map(async (mes) => {
          const q = new URLSearchParams({ competencia: mes.chave, supervisor, representante });
          const res = await fetch(`/api/campanha?${q.toString()}`, {
            credentials: "same-origin", cache: "no-store", signal: controller.signal,
          });
          const json = (await res.json()) as Retorno;
          if (!res.ok) throw new Error(json.erro || `Falha ao consultar ${mes.curto} (HTTP ${res.status})`);
          return [mes.chave, json] as const;
        }));
        if (!controller.signal.aborted) setDados(Object.fromEntries(respostas));
      } catch (e) {
        if (!controller.signal.aborted) {
          setErro(e instanceof Error ? e.message : "Erro ao consultar a campanha");
          setDados({});
        }
      } finally {
        if (!controller.signal.aborted) setCarregando(false);
      }
    };
    void carregar();
    return () => controller.abort();
  }, [supervisor, representante]);

  const supervisores = useMemo(() => [...new Set(Object.values(dados).flatMap(x => x.filtros.supervisores))].sort(), [dados]);
  const reps = useMemo(() => [...new Map(Object.values(dados).flatMap(x => x.filtros.representantes).map(r => [r.codigo, r])).values()].sort((a,b)=>a.nome.localeCompare(b.nome, "pt-BR")), [dados]);
  const ind = (mes: string, chave: string) => dados[mes]?.indicadores.find(x => x.chave === chave);
  // Projecao operacional, NAO sao pontos de premiacao concedidos.
  // Comercial: proporcao do valor realizado/meta, limitada a 100% da categoria.
  // Treinamentos: somente aprovados, no maximo 30 pontos.
  // Reativacao: nao pontuar enquanto constar DETECTADO_NAO_HOMOLOGADO.
  // REGRA DA CAMPANHA: 100% DA META = PONTOS INTEGRAIS.
  // Abaixo de 100% = ZERO. Sem meta/realizado = pendente.
  // Este painel usa indicadores consolidados.
  // A pontuacao individual e calculada na API de projecao.
  const situacaoMes = (chave: string) => {
    const resposta = dados[chave];

    if (!resposta) {
      return { homologado: false, previa: false, pontos: 0 };
    }

    let soma = 0;
    let possuiDados = false;

    for (const indicador of resposta.indicadores) {
      if (
        ["PRODUCAO", "FATURAMENTO", "KIDEX"].includes(indicador.chave)
      ) {
        if (
          indicador.metaValor > 0 &&
          indicador.realizadoValor !== null
        ) {
          possuiDados = true;

          // Nao arredondar o percentual antes de comparar.
          if (indicador.realizadoValor >= indicador.metaValor) {
            soma += indicador.pontos;
          }
        }
      } else if (
        indicador.chave === "TREINAMENTOS" &&
        indicador.status === "HOMOLOGADO_PARCIAL"
      ) {
        if (
          indicador.metaPares > 0 &&
          indicador.realizadoPares !== null
        ) {
          possuiDados = true;

          if (indicador.realizadoPares >= indicador.metaPares) {
            soma += indicador.pontos;
          }
        }
      }
    }


    // Incluir os 30 pontos conquistados ao atingir
    // a meta individual de reativacao.
    // Enquanto nao homologados, fazem parte da previa.
    const reativacao = resposta.indicadores.find(
      i => i.chave === "REATIVACAO"
    );

    const pontosReativacao =
      reativacao?.pontosProjetados ?? 0;

    if (pontosReativacao > 0) {
      possuiDados = true;
      soma += pontosReativacao;
    }

    return {
      homologado: Boolean(resposta.pontuacao.disponivel),
      previa: possuiDados && !resposta.pontuacao.disponivel,
      pontos: resposta.pontuacao.disponivel
        ? resposta.pontuacao.concedida
        : soma
    };
  };
  const geralHomologado = MESES.every(m => Boolean(dados[m.chave]?.pontuacao.disponivel));
  const geralPontos = MESES.reduce((t,m) => t + situacaoMes(m.chave).pontos, 0);
  // Faixas oficiais da campanha: nao ha beneficio proporcional.
  const percentualAmostra =
    geralPontos >= 1200 ? 100 :
    geralPontos >= 900 ? 75 :
    geralPontos >= 600 ? 50 :
    geralPontos >= 300 ? 25 : 0;

  const pontosProximaFaixa =
    geralPontos < 300 ? 300 :
    geralPontos < 600 ? 600 :
    geralPontos < 900 ? 900 :
    geralPontos < 1200 ? 1200 : null;
  const geralPrevia = MESES.some(m => situacaoMes(m.chave).previa);
  const mesesComMetas = MESES.filter(m => dados[m.chave]?.indicadores.some(i=>i.representantes>0)).length;

  return <div className={styles.layout}>
    {podeVerDesempenho && <PainelDesempenho />}
    <nav aria-label="Acesso à projeção individual" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <a href="/campanha/projecao" style={{ display: "inline-block", padding: "10px 16px", borderRadius: 9, background: "#173d5d", color: "#fff", textDecoration: "none", fontWeight: 700 }}>Pontuação por representante e supervisor</a>
      <span style={{ fontSize: 12, color: "#697b8f" }}>Projeção comercial · não homologada</span>
    </nav>
    {podeVerPainelGerencial && (
    <section className={styles.headerPanel}>
      <div className={styles.headerCopy}>
        <span className={styles.eyebrow}>PAINEL GERENCIAL · 09/11/2026 — 30/04/2027</span>
        <h2>Visão completa da campanha</h2>
        <p>Todos os meses em uma única matriz, com metas, realizados e acompanhamento de pontos.</p>
      </div>
      <div className={styles.filters}>
        <label>Supervisor
          <select value={supervisor} onChange={e => {setSupervisor(e.target.value); setRepresentante("");}}>
            <option value="">Todos autorizados</option>
            {supervisores.map(s => <option value={s} key={s}>{s}</option>)}
          </select>
        </label>
        <label>Representante
          <select value={representante} onChange={e => setRepresentante(e.target.value)}>
            <option value="">Todos autorizados</option>
            {reps.map(r => <option value={r.codigo} key={r.codigo}>{r.codigo} — {r.nome}</option>)}
          </select>
        </label>
      </div>
    </section>
    )}

    {carregando && <div className={styles.notice} role="status">Consultando os seis meses no Supabase...</div>}
    {erro && <div className={styles.error} role="alert">{erro}</div>}
    {!carregando && !erro && Object.keys(dados).length === MESES.length && <>
      <section className={styles.topArea} aria-label="Caixas d'agua da campanha">
        <Caixa nome="Campanha geral" pontos={geralPontos} maximo={MESES.length * 200} homologado={geralHomologado} previa={geralPrevia} geral />
        <div className={styles.topSummary}>
          <div style={{
            gridColumn: "1 / -1",
            padding: 15,
            borderRadius: 12,
            background: "linear-gradient(115deg,#fff7ed,#ffffff)",
            border: "1px solid #fed7aa",
            display: "grid",
            gap: 10
          }}>
            <span style={{
              fontWeight: 800,
              color: "#92400e",
              fontSize: 12
            }}>
              🎁 Amostra conquistada
            </span>

            <strong style={{
              fontSize: 32,
              color: percentualAmostra === 100 ? "#15803d" : "#ea580c"
            }}>
              {percentualAmostra}%
              <small style={{
                marginLeft: 9,
                fontSize: 12,
                color: "#64748b"
              }}>
                da amostra
              </small>
            </strong>

            <div style={{
              height: 12,
              background: "#ffedd5",
              borderRadius: 20,
              overflow: "hidden"
            }}>
              <div style={{
                height: "100%",
                width: `${percentualAmostra}%`,
                borderRadius: 20,
                background: percentualAmostra === 100
                  ? "#16a34a"
                  : "#f97316",
                transition: "width .3s ease"
              }} />
            </div>

            <span style={{
              fontSize: 12,
              color: "#475569"
            }}>
              {pontosProximaFaixa === null
                ? "Faixa maxima de 1.200 pontos atingida."
                : `Faltam ${qtd.format(
                    pontosProximaFaixa - geralPontos
                  )} pontos para a proxima faixa.`}
            </span>

            <span style={{
              fontSize: 10,
              color: "#92400e"
            }}>
              {geralHomologado
                ? "Pontuacao homologada."
                : "Previa baseada na pontuacao exibida. Beneficio ainda nao homologado."}
            </span>
          </div>
          <div><span>Competências com metas</span><strong>{mesesComMetas} <small>/ {MESES.length}</small></strong></div>
          <div><span>Pontuação máxima</span><strong>{qtd.format(MESES.length * 200)} <small>pontos</small></strong></div>
          <p>Pontuação integral somente ao atingir 100% da meta. Prévia consolidada não equivale à premiação individual homologada.</p>
        </div>
      </section>



      <section className={styles.section}>
        <div className={styles.sectionHeading}>
          <div><h3>Matriz de desempenho mensal</h3><span>Meta, realizado, atingimento e pontos por indicador</span></div>
          <button className={styles.secondaryButton} type="button" onClick={() => setDetalhes(x => !x)}>{detalhes ? "Visão compacta" : "Exibir detalhes"}</button>
        </div>
        <div className={styles.tableScroll}>
          <table className={styles.matrix}>
            <thead><tr><th>Indicador</th>{MESES.map(m => <th key={m.chave}>{m.curto}</th>)}<th>Total campanha</th></tr></thead>
            <tbody>
              {TIPOS.map(tipo => {
                const registros = MESES.map(m => ind(m.chave, tipo.chave));
                const quantidade = tipo.chave === "TREINAMENTOS" || tipo.chave === "REATIVACAO";
                const unidadeQuantidade = tipo.chave === "REATIVACAO" ? "clientes" : "treinamentos";
                const tituloRealizado = tipo.chave === "REATIVACAO" ? "Detectados" : "Homologados";
                const metaValorTotal = registros.reduce((t,i) => t+(i?.metaValor ?? 0),0);
                const metaParesTotal = registros.reduce((t,i) => t+(i?.metaPares ?? 0),0);
                const comRealizados = registros.some(i => i && i.realizadoValor !== null && i.realizadoPares !== null);
                const realizadoTotal = comRealizados ? registros.reduce((t,i)=>t+(i?.realizadoValor ?? 0),0) : null;
                const realizadoQtdTotal = registros.some(i => i && i.realizadoPares !== null)
                  ? registros.reduce((t,i)=>t+(i?.realizadoPares ?? 0),0) : null;
                const pontosTotal = registros.reduce((t,i)=>t+(i?.pontosConcedidos ?? 0),0);
                const pontosMaximosEquipe = registros.reduce((t,i)=>t+(i?.representantes ?? 0)*30,0);
                return <tr key={tipo.chave}>
                  <th scope="row"><strong>{tipo.nome}</strong><small>{tipo.pontos} pts/mês por representante · {tipo.pontos * MESES.length} pts possíveis por representante na campanha</small></th>
                  {MESES.map(m => {
                    const i = ind(m.chave, tipo.chave);
                    return <td key={m.chave}>
                      {!i ? <span className={styles.missing}>{tipo.chave === "TREINAMENTOS" || tipo.chave === "REATIVACAO" ? "Integração pendente" : "Sem meta cadastrada"}</span> :
                        quantidade ? <div className={styles.cell}><BarraAtingimento percentual={i.percentualPares} />
                          <span className={styles.cellLine}><small>Meta</small><strong>{`${pares.format(i.metaPares)} ${unidadeQuantidade}`}</strong></span>
                          {detalhes && <span className={styles.cellLine}><small>Representantes</small><span>{tipo.chave === "REATIVACAO" ? qtd.format(i.representantes) : `${qtd.format(i.representantes)} × 5`}</span></span>}
                          <span className={styles.cellLine}><small>{tituloRealizado}</small><strong>{i.realizadoPares === null ? "Aguardando" : qtd.format(i.realizadoPares)}</strong></span>
                          {detalhes && <span className={styles.cellLine}><small>Atingimento</small><span>{i.percentualPares === null ? "—" : `${qtd.format(i.percentualPares)}%`}</span></span>}
                          <span className={styles.cellState}>{tipo.chave === "REATIVACAO" ? `Pontos conquistados: ${qtd.format(i.pontosProjetados ?? 0)} · homologados: ${qtd.format(i.pontosConcedidos)} · ${i.status === "DETECTADO_NAO_HOMOLOGADO" ? "validação pendente" : i.status}` : `Pontos da equipe: ${qtd.format(i.pontosConcedidos)} / ${qtd.format(i.representantes * 30)} · até 30 por representante`}</span>
                        </div> : <div className={styles.cell}><BarraAtingimento percentual={i.percentualValor} />
                          <span className={styles.cellLine}><small>Meta R$</small><strong>{brl.format(i.metaValor)}</strong></span>
                          {detalhes && <span className={styles.cellLine}><small>Meta pares</small><span>{pares.format(i.metaPares)}</span></span>}
                          <span className={styles.cellLine}><small>Realizado</small><span>{i.realizadoValor === null ? "Aguardando" : brl.format(i.realizadoValor)}</span></span>
                          {detalhes && <span className={styles.cellLine}><small>Atingimento</small><span>{i.percentualValor === null ? "—" : `${qtd.format(i.percentualValor)}% *`}</span></span>}
                          <span className={styles.cellState}>Pontos oficiais aguardando homologação · prévia nas caixas</span>
                        </div>}
                    </td>;
                  })}
                  <td className={styles.totalCell}>
                    {registros.every(i => !i) ? <span className={styles.missing}>Pendente</span> : quantidade ? <div className={styles.cell}>
  <BarraAtingimento
    percentual={
      metaParesTotal > 0 && realizadoQtdTotal !== null
        ? realizadoQtdTotal / metaParesTotal * 100
        : null
    }
  />
                      <span className={styles.cellLine}><small>Meta</small><strong>{`${pares.format(metaParesTotal)} ${unidadeQuantidade}`}</strong></span>
                      <span className={styles.cellLine}><small>{tituloRealizado}</small><strong>{realizadoQtdTotal === null ? "Aguardando" : qtd.format(realizadoQtdTotal)}</strong></span>
                      <span className={styles.cellState}>{tipo.chave === "REATIVACAO" ? `Pontos conquistados: ${qtd.format(registros.reduce((s, x) => s + (x?.pontosProjetados ?? 0), 0))} · homologados: ${qtd.format(pontosTotal)}` : `Pontos da equipe: ${qtd.format(pontosTotal)} / ${qtd.format(pontosMaximosEquipe)} · até 180 por representante nos seis meses`}</span>
                    </div> : <div className={styles.cell}>
  <BarraAtingimento
    percentual={
      metaValorTotal > 0 && realizadoTotal !== null
        ? realizadoTotal / metaValorTotal * 100
        : null
    }
  />
                      <span className={styles.cellLine}><small>Meta R$</small><strong>{brl.format(metaValorTotal)}</strong></span>
                      {detalhes && <span className={styles.cellLine}><small>Meta pares</small><span>{pares.format(metaParesTotal)}</span></span>}
                      <span className={styles.cellLine}><small>Realizado</small><span>{realizadoTotal === null ? "Aguardando" : brl.format(realizadoTotal)}</span></span>
                      <span className={styles.cellState}>Até {tipo.pontos * MESES.length} pts por representante</span>
                    </div>}
                  </td>
                </tr>;
              })}
              <tr className={styles.pointsRow}><th>Pontuação mensal</th>{MESES.map(m => { const situacao = situacaoMes(m.chave); return <td key={m.chave}><strong>{situacao.homologado ? `${qtd.format(situacao.pontos)} / 200` : situacao.previa ? `~ ${qtd.format(situacao.pontos)} / 200` : "— / 200"}</strong><small>{situacao.homologado ? "Homologado" : situacao.previa ? "Projeção, não homologada" : "Sem realizados"}</small></td>; })}<td><strong>{geralHomologado ? `${qtd.format(geralPontos)} / ${qtd.format(MESES.length * 200)}` : geralPrevia ? `~ ${qtd.format(geralPontos)} / ${qtd.format(MESES.length * 200)}` : `— / ${qtd.format(MESES.length * 200)}`}</strong><small>{geralHomologado ? "Homologado" : "Projeção, não homologada"}</small></td></tr>
            </tbody>
          </table>
        </div>
        <p className={styles.tableNote}>* Atingimento operacional não equivale a pontos concedidos. Para pontuar, os realizados devem estar completos e homologados conforme o regulamento. Metas ausentes são exibidas como “Sem meta cadastrada”, nunca como zero.</p>
      </section>
    </>}
  </div>;
}
