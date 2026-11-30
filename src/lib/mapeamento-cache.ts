import "server-only";
import type { BaseMapeamento } from "./mapeamento-tipos";

const MODULO = "MAPEAMENTO_COMERCIAL";

async function consultar<T>(tabela: string, query: string): Promise<T> {

    const url = (
        process.env.SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
        ""
    ).replace(/\/+$/, "");

    const key = process.env.SUPABASE_SECRET_KEY || "";

    if (!url || !key) {
        throw new Error("Credenciais privadas Supabase ausentes.");
    }

    const resposta = await fetch(
        `${url}/rest/v1/${tabela}${query}`,
        {
            headers: {
                apikey: key,
                Authorization: `Bearer ${key}`,
                Accept: "application/json"
            },
            cache: "no-store",
            signal: AbortSignal.timeout(30000)
        }
    );

    if (!resposta.ok) {
        throw new Error(
            `Falha no cache comercial: HTTP ${resposta.status}`
        );
    }

    return await resposta.json() as T;
}


// CACHE_MAPEAMENTO_MEMORIA_V2

let memoriaComercial: {
    versao: string;
    dados: BaseMapeamento;
} | null = null;

const consultasPendentes = new Map<
    string,
    Promise<BaseMapeamento>
>();

let consultaAtivo: Promise<string> | null = null;

async function obterVersaoAtiva(): Promise<string> {

    if (consultaAtivo) return consultaAtivo;

    consultaAtivo = consultar<Array<{
        versao_id: string;
    }>>(
        "kidy_si_cache_ativo",
        `?modulo=eq.${MODULO}&select=versao_id`
    )
    .then(ativos => {

        if (ativos.length !== 1 || !ativos[0].versao_id) {
            throw new Error("Nenhuma versao comercial ativa.");
        }

        const id = ativos[0].versao_id;

        if (!/^[0-9a-f-]{36}$/i.test(id)) {
            throw new Error("Identificador de versao invalido.");
        }

        return id;
    })
    .finally(() => {
        consultaAtivo = null;
    });

    return consultaAtivo;
}

export async function lerMapeamentoCache(): Promise<BaseMapeamento> {

    const id = await obterVersaoAtiva();

    if (memoriaComercial?.versao === id) {

        console.info("[MAPEAMENTO CACHE] COMERCIAL: HIT", id);

        return memoriaComercial.dados;
    }

    const existente = consultasPendentes.get(id);

    if (existente) {

        console.info("[MAPEAMENTO CACHE] COMERCIAL: REUTILIZANDO CONSULTA");

        return existente;
    }

    console.info("[MAPEAMENTO CACHE] COMERCIAL: MISS", id);

    const consulta = carregarVersaoComercial(id)
        .then(dados => {

            memoriaComercial = {
                versao: id,
                dados
            };

            return dados;
        })
        .finally(() => {
            consultasPendentes.delete(id);
        });

    consultasPendentes.set(id, consulta);

    return consulta;
}

async function carregarVersaoComercial(
    id: string
): Promise<BaseMapeamento> {

    const registros = await consultar<Array<{
        referencia: string;
        total_linhas: number;
        total_clientes: number;
        clientes_sem_ibge: number;
        dados: BaseMapeamento;
    }>>(
        "kidy_si_cache_mapeamento_comercial",
        `?versao_id=eq.${id}` +
        "&select=referencia,total_linhas,total_clientes,clientes_sem_ibge,dados"
    );

    if (registros.length !== 1) {
        throw new Error("Cache ativo nao localizado.");
    }

    const registro = registros[0];
    const base = registro.dados;

    if (
        !base ||
        !Array.isArray(base.linhas) ||
        !Array.isArray(base.resumo) ||
        base.referencia !== registro.referencia ||
        base.linhas.length !== registro.total_linhas ||
        registro.total_clientes <= 0 ||
        registro.clientes_sem_ibge !== 0
    ) {
        throw new Error("Cache comercial inconsistente.");
    }

    const totalClientes = base.linhas.reduce(
        (n, linha) => n + Number(linha.clientes || 0),
        0
    );

    if (totalClientes !== registro.total_clientes) {
        throw new Error("Total de clientes divergente.");
    }

    return base;
}