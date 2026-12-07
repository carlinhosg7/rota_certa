import 'server-only';
import { artSnapshot, artBuffer } from './art-drive';
import { parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

const dims = ['data','mercado','regiao','supervisor','representante','uf'] as const;
const metrics = ['linhas','faturamento','volume','impostos_bi','receita_liquida_bi','frete_bi','royalties','despesas_diretas_bi','mcb_bi','cmv','lucro_bi','linhas_simulaveis','receita_bruta_simulavel','receita_liquida_simulavel','lucro_bi_simulavel','frete_bi_simulavel','frete_kidy','mcb_kidy','lucro_kidy'] as const;
type Metric = typeof metrics[number];
type Row = Record<typeof dims[number],string> & Record<Metric,number>;
const empty = () => Object.fromEntries(metrics.map(k=>[k,0])) as Record<Metric,number>;
const sum = (a:Record<Metric,number>,r:Row) => {for(const k of metrics)a[k]+=r[k];};
const pct=(a:number,b:number)=>b>0?a/b*100:null;
const finish=(a:Record<Metric,number>)=>({...a,lucratividade:pct(a.lucro_bi,a.faturamento),mcb_percentual:pct(a.mcb_bi,a.receita_liquida_bi),lucro_kidy_percentual:pct(a.lucro_kidy,a.receita_bruta_simulavel),lucro_bi_comparavel_percentual:pct(a.lucro_bi_simulavel,a.receita_bruta_simulavel)});
let cache:{versao:string;criado:string;rows:Row[];key:string;snapshot:Awaited<ReturnType<typeof artSnapshot>>}|null=null;
async function load(){
 const snapshot=await artSnapshot();
 const c=snapshot.control;
 const key=snapshot.key;
 if(!/^ART_\d{8}_\d{6}_\d{6}$/.test(c.versao)||c.status!=='VALIDADO_TECNICAMENTE_LOCAL')throw new Error('Controle ART invalido');
 if(cache&&cache.key===key)return cache;
 const buf=await artBuffer(snapshot,'ART_MAPEAMENTO.parquet');
 const file=new Uint8Array(buf).buffer;
 const raw=await parquetReadObjects({file,compressors});
 if(raw.length!==c.linhas_mapeamento)throw new Error('Quantidade ART divergente');
 const rows=raw.map(r=>{
  for(const k of dims)if(typeof r[k]!=='string')throw new Error('Dimensao ART invalida: '+k);
  for(const k of metrics)if(typeof r[k]!=='number'||!Number.isFinite(r[k]))throw new Error('Metrica ART invalida: '+k);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r.data))throw new Error('Data ART invalida');
  return r as Row;
 });
 const a=empty();for(const r of rows)sum(a,r);
 if(a.linhas!==c.linhas||['faturamento','lucro_bi','receita_liquida_bi','mcb_bi'].some(k=>Math.abs(a[k as Metric]-Number(c.totais?.[k]))>0.01||!Number.isFinite(Number(c.totais?.[k]))))throw new Error('Conciliacao ART divergente');
 cache={versao:c.versao,criado:String(c.criado),rows,key,snapshot};return cache;
}
function artNoEscopo(r:Record<string,unknown>,reps:Set<string>|null){
 if(reps===null)return true;
 const sup=String(r.supervisor??'').trim().toUpperCase();
 const rep=String(r.representante??'').trim();
 const repCodigo=rep.match(/^(\d+)(?:\.0+)?(?:\s*[-–—]\s*.*)?$/)?.[1]??'';
 return (sup==='B2B'||/^9920(?:\.0+)?(?:\s*[-–—]\s*B2B)?$/.test(sup)) && reps.has(repCodigo);
}
export async function consultarArt(p:URLSearchParams,reps:Set<string>|null=null){
 const c=await load();
 if(p.get('modo')==='mapa-anual'){
  const filtros=['supervisor','representante','uf'] as const;
  const anos=[2025,2026,2027];
  const totais=new Map(anos.map(ano=>[ano,empty()]));
  for(const r of c.rows){
   if(!artNoEscopo(r,reps))continue;
   if(r.mercado!=='NACIONAL'||filtros.some(k=>p.get(k)&&r[k]!==p.get(k)))continue;
   const a=totais.get(Number(r.data.slice(0,4)));if(a)sum(a,r);
  }
  return {versao:c.versao,criado:c.criado,anos:anos.map(ano=>{const a=totais.get(ano)!;return {ano,lucratividade:pct(a.lucro_bi,a.faturamento)};})};
 }
 const mapa=p.get('modo')==='mapa';
 const inicio=mapa?'2026-11-09':p.get('inicio')||'';const fim=mapa?'2027-04-30':p.get('fim')||'';
 if((inicio&&!/^\d{4}-\d{2}-\d{2}$/.test(inicio))||(fim&&!/^\d{4}-\d{2}-\d{2}$/.test(fim))||(inicio&&fim&&inicio>fim))throw new Error('Periodo invalido');
 const base=c.rows.filter(r=>artNoEscopo(r,reps)&&(!mapa||r.mercado==='NACIONAL'));
 const filtros=['mercado','regiao','supervisor','representante','uf'] as const;
 const opcoes=Object.fromEntries(filtros.map(k=>[k,[...new Set(base.map(r=>r[k]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true}))]));
 const rows=base.filter(r=>(!inicio||r.data>=inicio)&&(!fim||r.data<=fim)&&filtros.every(k=>!p.get(k)||r[k]===p.get(k)));
 const total=empty();const groups=new Map<string,{regiao:string;supervisor:string;representante:string;uf:string;mercado:string;v:Record<Metric,number>}>();
 for(const r of rows){sum(total,r);const key=JSON.stringify([r.mercado,r.regiao,r.supervisor,r.representante,r.uf]);let g=groups.get(key);if(!g){g={mercado:r.mercado,regiao:r.regiao,supervisor:r.supervisor,representante:r.representante,uf:r.uf,v:empty()};groups.set(key,g);}sum(g.v,r);}
 const detalhe=p.get('detalhe');
 const extra=!mapa&&detailFields.includes(detalhe as DetailField)?await detalhar(c,p,detalhe as DetailField,inicio,fim,reps):null;
 if(extra&&(extra.total.linhas!==total.linhas||Math.abs(extra.total.faturamento-total.faturamento)>0.01||Math.abs(extra.total.lucro_bi-total.lucro_bi)>0.01))throw new Error('Detalhamento ART divergente');
 return {versao:c.versao,criado:c.criado,inicio,fim,opcoes,anos:[...new Set(base.map(r=>r.data.slice(0,4)))].sort(),detalhe:extra,total:finish(total),grupos:[...groups.values()].map(({v,...d})=>({...d,...finish(v)})).sort((a,b)=>b.faturamento-a.faturamento),semUF:rows.filter(r=>r.mercado==='NACIONAL'&&!r.uf).reduce((s,r)=>s+r.linhas,0)};
}

const detailFields=['cliente','grupo','produto','referencia','pedido'] as const;
type DetailField=typeof detailFields[number];
// Read only requested columns; do not cache individual customer/order data indefinitely.
async function detalhar(c:Awaited<ReturnType<typeof load>>,p:URLSearchParams,field:DetailField,inicio:string,fim:string,reps:Set<string>|null){
 const buf=await artBuffer(c.snapshot,'ART_PEDIDOS.parquet');
 const columns=[...dims,field,...metrics.filter(k=>!['linhas','linhas_simulaveis','receita_bruta_simulavel','receita_liquida_simulavel','lucro_bi_simulavel','frete_bi_simulavel'].includes(k))];
 const raw=await parquetReadObjects({file:new Uint8Array(buf).buffer,compressors,columns:[...new Set(columns)]});
 const filters=dims.filter(k=>k!=='data');
 const groups=new Map<string,Record<Metric,number>>();const total=empty();
 for(const r of raw){
  if(!artNoEscopo(r,reps))continue;
  if((inicio&&String(r.data)<inicio)||(fim&&String(r.data)>fim)||filters.some(k=>p.get(k)&&String(r[k]??'')!==p.get(k)))continue;
  const key=String(r[field]??'').trim();let g=groups.get(key);if(!g){g=empty();groups.set(key,g);}
  for(const k of metrics){if(['linhas','linhas_simulaveis','receita_bruta_simulavel','receita_liquida_simulavel','lucro_bi_simulavel','frete_bi_simulavel','frete_kidy','mcb_kidy','lucro_kidy'].includes(k))continue;const v=r[k];if(typeof v!=='number'||!Number.isFinite(v))throw new Error('Metrica detalhada invalida');g[k]+=v;total[k]+=v;}
  g.linhas++;total.linhas++;
  if(['frete_kidy','mcb_kidy','lucro_kidy'].every(k=>typeof r[k]==='number'&&Number.isFinite(r[k]))){
   for(const a of [g,total]){a.linhas_simulaveis++;a.receita_bruta_simulavel+=Number(r.faturamento);a.receita_liquida_simulavel+=Number(r.receita_liquida_bi);a.lucro_bi_simulavel+=Number(r.lucro_bi);a.frete_bi_simulavel+=Number(r.frete_bi);a.frete_kidy+=Number(r.frete_kidy);a.mcb_kidy+=Number(r.mcb_kidy);a.lucro_kidy+=Number(r.lucro_kidy);}
  }
 }
 const term=(p.get('busca')||'').trim().toLocaleLowerCase('pt-BR');
 const all=[...groups].filter(([k])=>!term||k.toLocaleLowerCase('pt-BR').includes(term)).sort((a,b)=>b[1].faturamento-a[1].faturamento||a[0].localeCompare(b[0]));
 const page=Math.min(Math.max(0,Math.floor(Number(p.get('pagina'))||0)),Math.max(0,Math.ceil(all.length/40)-1));
 return {total:finish(total),quantidade:all.length,pagina:page,grupos:all.slice(page*40,(page+1)*40).map(([rotulo,v])=>({rotulo,...finish(v)}))};
}
