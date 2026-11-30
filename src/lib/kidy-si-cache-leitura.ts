import "server-only";
import type { ClienteCarteira } from "./carteira-2027-data";
import type { MunicipioGeo } from "./comercial-data";

// Fase 3: somente preview LOCAL. Nao altera o ponteiro ativo no Supabase.
// Fase 6: nenhum UUID fixo. Apenas pares de materializacoes completos.
const MAX_IDADE_HORAS = 36;

function credenciais() {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const chave = process.env.SUPABASE_SECRET_KEY || "";
  if (!base || !chave) throw new Error("Cache KIDY: credenciais Supabase ausentes");
  if (!base.includes("cyebiaifwyyikhskuoug.supabase.co")) throw new Error("Cache KIDY: projeto Supabase divergente");
  const headers: Record<string, string> = { apikey: chave };
  if (chave.startsWith("eyJ") && chave.split(".").length === 3) headers.Authorization = `Bearer ${chave}`;
  return { base, headers };
}

async function lerRest<T>(tabela: string, params: Record<string, string>): Promise<T[]> {
  const { base, headers } = credenciais();
  const query = new URLSearchParams(params);
  const url = `${base}/rest/v1/${tabela}?${query}`;
  let ultimoErro: Error | undefined;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const resposta = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(30000) });
    if (resposta.ok) return await resposta.json() as T[];
    const body = (await resposta.text()).slice(0, 300);
    ultimoErro = new Error(`Cache ${tabela}: HTTP ${resposta.status}: ${body}`);
    if (resposta.status !== 401 || !body.includes("PGRST303") || tentativa === 2) break;
  }
  throw ultimoErro || new Error(`Cache ${tabela}: erro desconhecido`);
}

type Meta = {
  id: string;
  estado: string;
  total_esperado: number;
  total_registros: number;
  modulo: string;
  referencia: string | null;
  validacao: { resumo?: Record<string, unknown>; lote_id?: string };
  validado_em: string;
};

let parMemoria: { expira: number; carteira: Meta; mapa: Meta } | null = null;
let parPendente: Promise<{ carteira: Meta; mapa: Meta }> | null = null;

async function obterParValidado(): Promise<{ carteira: Meta; mapa: Meta }> {
  if (parMemoria && parMemoria.expira > Date.now()) return parMemoria;
  if (!parPendente) parPendente = (async () => {
    const linhas = await lerRest<Meta>("kidy_si_cache_versoes", {
      select: "id,modulo,referencia,estado,total_esperado,total_registros,validacao,validado_em",
      estado: "eq.VALIDADO", modulo: "in.(CARTEIRA_2027,MAPA_OPORTUNIDADES)",
      order: "validado_em.desc", limit: "80",
    });
    const elegivel = (v: Meta) => {
      const t = new Date(v.validado_em).getTime();
      return v.estado === "VALIDADO" && v.total_registros === v.total_esperado &&
        v.total_registros > 0 && Number.isFinite(t) && t <= Date.now() + 60000 &&
        Date.now() - t <= MAX_IDADE_HORAS * 3600000;
    };
    const carteiras = linhas.filter(v => v.modulo === "CARTEIRA_2027" && elegivel(v));
    const mapas = linhas.filter(v => v.modulo === "MAPA_OPORTUNIDADES" && elegivel(v));
    const pares: Array<{ carteira: Meta; mapa: Meta; momento: number }> = [];
    for (const carteira of carteiras) {
      const lote = carteira.validacao?.lote_id || "";
      for (const mapa of mapas) {
        // Lotes novos: UUID comum gerado no mesmo processamento.
        // Legado (Fase 2): pareamento unico pelo dia e proximidade da carga.
        const loteMapa = mapa.validacao?.lote_id || "";
        const combinado = lote && loteMapa
          ? lote === loteMapa
          : !lote && !loteMapa && carteira.referencia === mapa.referencia &&
            Math.abs(new Date(carteira.validado_em).getTime() - new Date(mapa.validado_em).getTime()) <= 2 * 3600000;
        if (combinado) {
          pares.push({ carteira, mapa, momento: Math.min(
            new Date(carteira.validado_em).getTime(), new Date(mapa.validado_em).getTime()
          ) });
        }
      }
    }
    pares.sort((a,b) => b.momento - a.momento);
    const par = pares[0];
    if (!par) throw new Error("Cache KIDY: nenhum par CARTEIRA/MAPA completo, validado e recente");
    const resultado = { carteira: par.carteira, mapa: par.mapa };
    parMemoria = { ...resultado, expira: Date.now() + 30000 };
    return resultado;
  })().finally(() => { parPendente = null; });
  return parPendente;
}

async function checarVersao(modulo: string): Promise<Meta> {
  const par = await obterParValidado();
  return modulo === "CARTEIRA_2027" ? par.carteira : par.mapa;
}

let memoriaCarteira: { expira: number; resultado: { clientes: ClienteCarteira[]; resumo: Record<string, unknown> } } | null = null;
let leituraCarteira: Promise<{ clientes: ClienteCarteira[]; resumo: Record<string, unknown> }> | null = null;

export async function lerCarteiraCachePreview() {
  if (memoriaCarteira && memoriaCarteira.expira > Date.now()) return memoriaCarteira.resultado;
  if (!leituraCarteira) leituraCarteira = (async () => {
    const meta = await checarVersao("CARTEIRA_2027");
    const paginas = Math.ceil(meta.total_registros / 1000);
    const resultados: ClienteCarteira[][] = new Array(paginas);
    let proxima = 0;
    async function trabalhador() {
      while (proxima < paginas) {
        const i = proxima++;
        const linhas = await lerRest<{ dados: ClienteCarteira }>("kidy_si_cache_carteira", {
          select: "dados", versao_id: `eq.${meta.id}`, order: "codigo_cliente.asc",
          limit: "1000", offset: String(i * 1000),
        });
        const esperado = Math.min(1000, meta.total_registros - i * 1000);
        if (linhas.length !== esperado) throw new Error(`Cache Carteira incompleto na pagina ${i+1}: ${linhas.length}/${esperado}`);
        resultados[i] = linhas.map(l => l.dados);
      }
    }
    await Promise.all(Array.from({length: Math.min(5, paginas)}, () => trabalhador()));
    const clientes = resultados.flat();
    if (clientes.length !== meta.total_registros || new Set(clientes.map(c => c.codigoCliente)).size !== meta.total_registros) {
      throw new Error("Cache Carteira: total ou codigos distintos inconsistentes");
    }
    const resultado = { clientes, resumo: meta.validacao?.resumo || {} };
    memoriaCarteira = { expira: Date.now() + 5 * 60000, resultado };
    return resultado;
  })().finally(() => { leituraCarteira = null; });
  return leituraCarteira;
}

export type ClienteCacheMapa = {
  codigo: string; razao: string; cidade: string; uf: string; cityKey: string;
  rep: string; sup: string; prioridade: number; diasSemCompra: number;
  status: string; ultimaCompra: Date | null; limite: number; bloqueio: string;
  temReposicao: boolean; qtdReposicoes: number; temCampanhaReposicao: boolean;
  qtdReposicoesCampanha: number;
  reposicoes: Array<{ referencia: string; nome: string; ultimaCompra: Date; diasSemCompra: number; campanha: string | null }>;
};

export async function lerMapaCachePreview(rep: string, sup: string): Promise<{ clientes: ClienteCacheMapa[]; municipios: MunicipioGeo[] } | null> {
  const meta = await checarVersao("MAPA_OPORTUNIDADES");
  const registros = await lerRest<{ codigo_representante: string; codigo_supervisor: string; total_clientes: number; resumo: { clientes: Array<Omit<ClienteCacheMapa, "ultimaCompra" | "reposicoes"> & { ultimaCompra: string | null; reposicoes: Array<Omit<ClienteCacheMapa["reposicoes"][number], "ultimaCompra"> & { ultimaCompra: string }> }>; municipios: MunicipioGeo[] } }>("kidy_si_cache_mapa", {
    select: "codigo_representante,codigo_supervisor,total_clientes,resumo",
    versao_id: `eq.${meta.id}`, codigo_representante: `eq.${rep}`, limit: "1",
  });
  const registro = registros[0];
  // Ausencia (ex.: rep 379) deve cair na consulta antiga; nunca inventar clientes.
  if (!registro) return null;
  if (registro.codigo_supervisor !== sup) throw new Error("Cache Mapa: supervisor diverge do cadastro oficial");
  const data = registro.resumo;
  if (!Array.isArray(data?.clientes) || !Array.isArray(data?.municipios) || data.clientes.length !== registro.total_clientes) {
    throw new Error("Cache Mapa: resumo incompleto");
  }
  const clientes = data.clientes.map(c => ({
    ...c,
    ultimaCompra: c.ultimaCompra ? new Date(c.ultimaCompra) : null,
    reposicoes: (c.reposicoes || []).map(r => ({ ...r, ultimaCompra: new Date(r.ultimaCompra) })),
  }));
  return { clientes, municipios: data.municipios };
}
