import "server-only";

import {
    carregarMapaRepresentantes,
    type MapaRepresentantes
} from "./representantes-oficiais";

const TTL = 60000;

let memoria: {
    dados: MapaRepresentantes;
    validade: number;
} | null = null;

let pendente: Promise<MapaRepresentantes> | null = null;

export async function carregarRepresentantesMapeamento(): Promise<MapaRepresentantes> {

    if (memoria && memoria.validade > Date.now()) {

        console.info("[MAPEAMENTO CACHE] REPRESENTANTES: HIT");

        return memoria.dados;
    }

    if (pendente) {

        console.info("[MAPEAMENTO CACHE] REPRESENTANTES: REUTILIZANDO CONSULTA");

        return pendente;
    }

    console.info("[MAPEAMENTO CACHE] REPRESENTANTES: MISS");

    pendente = carregarMapaRepresentantes()
        .then(dados => {

            memoria = {
                dados,
                validade: Date.now() + TTL
            };

            return dados;
        })
        .finally(() => {
            pendente = null;
        });

    return pendente;
}