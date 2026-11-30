import "server-only";
import { sugerirRota } from "./comercial-data";
import type { ClienteCacheMapa } from "./kidy-si-cache-leitura";
import type { MunicipioGeo } from "./comercial-data";

type Opc = {
  rep: string; cidade: string; clientesCidade: string; raio: number;
  perfil: string; supervisores: Array<{codigo:string;nome:string;label:string}>;
  representantes: string[]; resumo: ClienteCacheMapa[]; municipios: MunicipioGeo[];
};

export function montarMapaCachePreview(o: Opc) {
  const { rep, cidade, clientesCidade, raio, perfil, supervisores, representantes, resumo, municipios } = o;
  const cidades = [...new Set(resumo.map(x => x.cityKey))].sort();
  const selecionadosBase = cidade ? resumo.filter(x => x.cityKey === cidade) : resumo;
  const kpis = {
    clientes: selecionadosBase.length,
    vermelhos: selecionadosBase.filter(x => x.status.startsWith("🔴")).length,
    amarelos: selecionadosBase.filter(x => x.status.startsWith("🟡")).length,
    verdes: selecionadosBase.filter(x => x.status.startsWith("🟢")).length,
  };
  const cidadeParaClientes = clientesCidade || cidade;
  const clientes = (cidadeParaClientes ? resumo.filter(x => x.cityKey === cidadeParaClientes) : [...resumo])
    .sort((a,b) => b.prioridade-a.prioridade || b.diasSemCompra-a.diasSemCompra)
    .slice(0,1000)
    .map(x => ({
      codigo:x.codigo, razao:x.razao, cidade:x.cidade, uf:x.uf, status:x.status,
      diasSemCompra:x.diasSemCompra,
      ultimaCompra:x.ultimaCompra?.toISOString().slice(0,10),
      limite:x.limite, bloqueio:x.bloqueio,
      temReposicao:x.temReposicao, qtdReposicoes:x.qtdReposicoes,
      temCampanhaReposicao:x.temCampanhaReposicao,
      qtdReposicoesCampanha:x.qtdReposicoesCampanha,
      reposicoes:x.reposicoes.slice(0,20).map(r=>({
        referencia:r.referencia, nome:r.nome,
        ultimaCompra:r.ultimaCompra.toISOString().slice(0,10),
        diasSemCompra:r.diasSemCompra, campanha:r.campanha,
      })),
    }));
  const rota = cidade && municipios.length
    ? sugerirRota(cidade,rep,[],[],municipios,[],8,raio,resumo as any).map((r,index)=>({
        ordem:r.sequencia ?? index+1,
        cidade:r.cidade,uf:r.uf,cityKey:r.cityKey,lat:r.lat,lon:r.lon,
        distanciaKm:Math.round(r.distanciaKm*10)/10,
        distanciaAnteriorKm:Math.round((r.distanciaAnteriorKm??0)*10)/10,
        distanciaAcumuladaKm:Math.round((r.distanciaAcumuladaKm??0)*10)/10,
        clientes:r.clientes,vermelhos:r.vermelhos,amarelos:r.amarelos,verdes:r.verdes,
        clientesReposicao:r.clientesReposicao,referenciasReposicao:r.referenciasReposicao,
        clientesCampanha:r.clientesCampanha,referenciasCampanha:r.referenciasCampanha,
        diasSemCompraMedio:Math.round(r.diasSemCompraMedio),
        limiteTotal:Math.round(r.limiteTotal*100)/100,
        score:Math.round(r.score*10000)/10000,
      }))
    : [];
  return { supervisores,representantes,cidades,kpis,clientes,rota,raio,
    cidadeBase:cidade||null,cidadeClientes:cidadeParaClientes||null,perfil };
}
