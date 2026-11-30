import type {ColecaoHistorica} from './mapeamento-tipos';
export type ProjecaoCobertura={meta:number;faltam:number;historico:{rotulo:string;positivados:number;percentual:number;diasUteis:number}[];probabilidade:number|null;risco:number|null;vendedoresAdicionais:number|null;projecaoCentral:number|null;cenarios:{conservador:number;central:number;otimista:number}|null;nota:string};
const arredondar=(v:number)=>Math.max(0,Math.min(100,Math.round(v)));
const quantil=(a:number[],q:number)=>{const b=[...a].sort((x,y)=>x-y);const t=(b.length-1)*q;return b[Math.floor(t)]+(b[Math.ceil(t)]-b[Math.floor(t)])*(t%1)};
export function calcularProjecao(clientes:number,positivados:number,diasDecorridos:number,diasTotais:number,historico:ColecaoHistorica[]|undefined):ProjecaoCobertura{
 const meta=Math.ceil(clientes*.8),faltam=Math.max(0,meta-positivados);
 const historicoVisivel=(historico||[]).map(h=>({rotulo:h.rotulo,positivados:h.positivados,percentual:clientes?h.positivados/clientes*100:0,diasUteis:h.diasUteis}));
 const nota='Simulacao exploratoria, nao probabilidade calibrada. Historico retrospectivo sobre a carteira atual; nao comprova visitas nem produtividade de novas contratacoes.';
 const vazio={meta,faltam,historico:historicoVisivel,probabilidade:null,risco:null,vendedoresAdicionais:null,projecaoCentral:null,cenarios:null,nota};
 if(!clientes||!historico||historico.length!==4||historico.some(h=>!h.diasUteis||h.positivados<0))return vazio;
 if(faltam===0)return {...vazio,probabilidade:100,risco:0,vendedoresAdicionais:0,projecaoCentral:positivados,cenarios:{conservador:positivados,central:positivados,otimista:positivados}};
 const restantes=Math.max(0,diasTotais-diasDecorridos);
 if(restantes===0)return {...vazio,probabilidade:0,risco:100,vendedoresAdicionais:null,projecaoCentral:positivados,cenarios:{conservador:positivados,central:positivados,otimista:positivados}};
 const taxas=historico.map(h=>Math.min(clientes,h.positivados)/h.diasUteis);
 const taxaAtual=diasDecorridos>0?positivados/diasDecorridos:0;
 const pesoAtual=diasDecorridos>0?Math.min(.65,diasDecorridos/diasTotais):0;
 const amostras:number[]=[]; let semente=712367;
 const aleatorio=()=>{semente=(Math.imul(semente,1664525)+1013904223)>>>0;return semente/4294967296};
 for(let i=0;i<2000;i++){
  const historica=taxas[Math.floor(aleatorio()*taxas.length)];
  const variacao=.75+aleatorio()*.5; // variacao operacional +/-25%: hipotese de cenario
  const taxa=Math.max(0,(historica*(1-pesoAtual)+taxaAtual*pesoAtual)*variacao);
  amostras.push(Math.min(clientes,positivados+Math.floor(taxa*restantes)));
 }
 const prob=arredondar(amostras.filter(n=>n>=meta).length/amostras.length*100);
 const central=Math.round(quantil(amostras,.5));
 const taxasOrdem=[...taxas].sort((a,b)=>a-b);
 const taxaCapacidade=Math.max(0,quantil(taxasOrdem,.5)*(1-pesoAtual)+taxaAtual*pesoAtual);
 const extras=taxaCapacidade>0?Math.max(0,Math.ceil(faltam/(taxaCapacidade*restantes))-1):null;
 return {meta,faltam,historico:historicoVisivel,probabilidade:prob,risco:100-prob,vendedoresAdicionais:extras,projecaoCentral:central,
  cenarios:{conservador:Math.round(quantil(amostras,.1)),central,otimista:Math.round(quantil(amostras,.9))},nota};
}
