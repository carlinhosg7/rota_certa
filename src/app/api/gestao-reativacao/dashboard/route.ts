import { escopoSafetech, codigoNoEscopoSafetech } from "@/lib/safetech-carteira";
import { NextRequest, NextResponse } from 'next/server';
import { validarToken } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { acessoGlobal, representantesPermitidos, regionaisPermitidas } from '@/lib/escopo-acesso';
import { obterEscopoPrepostoCarteira } from '@/lib/escopo-preposto-carteira';
import { carregarMapaRepresentantes, normalizarRepresentante } from '@/lib/representantes-oficiais';
import { carregarCarteiraSafetech as carregarCarteira2027 } from "@/lib/safetech-carteira";
import { lerMapeamentoCache } from '@/lib/mapeamento-cache';
import type { MunicipioMapeado } from '@/lib/mapeamento-tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const CAMPANHA = 'CONQUISTE_AMOSTRA_2027';
const MESES = ['2026-11-01','2026-12-01','2027-01-01','2027-02-01','2027-03-01','2027-04-01'];
const cod = (v: unknown) => String(v ?? '').trim().replace(/\.0+$/, '');
const norm = (v: unknown) => cod(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const keyCity = (uf:unknown,cidade:unknown) => `${norm(uf)}|${norm(cidade)}`;
type Meta = {competencia:string;codigo_representante:string;meta_clientes:number;atualizado_em:string};
type Evento = {codigo_cliente:string;codigo_representante:string;codigo_supervisor:string;data_compra:string;numero_pedido:string;confirmado:boolean;competencia:string;registrado_em:string};
type Real = {cliente:string;rep:string;sup:string;data:string;confirmado:boolean};
const erro = (s:string,status:number) => NextResponse.json({erro:s},{status,headers:{'Cache-Control':'private, no-store'}});

export async function GET(req: NextRequest) {
 try {
  const token = req.cookies.get('kidy_session')?.value;
  const u = token ? await validarToken(token) : null;
  if (!u) return erro('Sessão inválida.',401);
  const perfil = cod(u.perfil).toUpperCase();
  if (!['ADMIN','ADMINISTRADOR','DIRETOR','GERENTE','SUPERVISOR','REPRESENTANTE','REP'].includes(perfil)) return erro('Acesso não autorizado.',403);
  const login=cod(u.usuario).toLowerCase();
  if (['REPRESENTANTE','REP'].includes(perfil) && (/^\d{5,}$/.test(login) || login==='demo.rep3' || await obterEscopoPrepostoCarteira(u))) return erro('Painel de metas agregadas ainda não disponível para prepostos.',403);
  const q=req.nextUrl.searchParams;
  const competencia=q.get('competencia') || 'ACUMULADO';
  const sup=cod(q.get('supervisor')), rep=cod(q.get('representante'));
  if (competencia!=='ACUMULADO' && !MESES.includes(competencia)) return erro('Competência inválida.',400);
  const [oficiais,permitidos,regionais]=await Promise.all([carregarMapaRepresentantes(),representantesPermitidos(u),['REP','REPRESENTANTE'].includes(perfil)?Promise.resolve(null):regionaisPermitidas(u)]);
  const global=acessoGlobal(u);
  const oficial=(r:unknown)=>normalizarRepresentante(cod(r),oficiais).codigo;
  const permitidosSet=permitidos===null?null:new Set(permitidos.map(oficial));
  const cadastro=(r:string)=>oficiais.cadastro.get(r);
  const supervisor=(r:string)=>cod(normalizarRepresentante(r,oficiais).supervisor);
  const autorizado=(r:string,s:string)=>global || (cadastro(r)?.ativo===true&&permitidosSet!==null&&permitidosSet.has(r)&&(regionais===null||regionais.has(s)));
  const reps=[...oficiais.cadastro.values()].filter(r=>r.ativo && autorizado(cod(r.codigo_rep),cod(r.codigo_supervisor))).map(r=>({codigo:cod(r.codigo_rep),nome:r.nome_rep||cod(r.codigo_rep),supervisor:cod(r.codigo_supervisor),regional:r.regional||cod(r.codigo_supervisor)}));
  const sups=[...new Map(reps.filter(r=>r.supervisor).map(r=>[r.supervisor,{codigo:r.supervisor,nome:r.regional}])).values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
  if (sup&&!sups.some(s=>s.codigo===sup)) return erro('Regional fora do escopo.',403);
  if (rep&&!reps.some(r=>r.codigo===rep&&(!sup||r.supervisor===sup))) return erro('Representante fora do escopo.',403);
  const visivel=(r:string,s:string)=>autorizado(r,s)&&(!rep||r===rep)&&(!sup||s===sup);
  const {data:metasData,error:metasErro}=await supabase.from('kidy_campanha_metas_reativacao').select('competencia,codigo_representante,meta_clientes,atualizado_em').eq('campanha',CAMPANHA).in('competencia',MESES).range(0,999);
  if(metasErro)throw metasErro;
  const metas=(metasData??[]) as Meta[];
  if(!metas.length||metas.length>=1000)throw Error('Metas ausentes ou limite de consulta atingido.');
  const metasChaves=new Set<string>();
  for(const m of metas){const k=`${m.competencia}|${oficial(m.codigo_representante)}`;if(metasChaves.has(k)||!Number.isSafeInteger(Number(m.meta_clientes))||Number(m.meta_clientes)<0)throw Error('Meta duplicada ou inválida.');metasChaves.add(k);}
  const metasVisiveis=metas.filter(m=>(competencia==='ACUMULADO'||m.competencia===competencia)&&visivel(oficial(m.codigo_representante),supervisor(oficial(m.codigo_representante))));
  const meta=metasVisiveis.length?metasVisiveis.reduce((a,m)=>a+Number(m.meta_clientes),0):null;
  const eventos:Evento[]=[];
  const partes=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const parte=(t:string)=>partes.find(p=>p.type===t)?.value||'';
  const hoje=`${parte('year')}-${parte('month')}-${parte('day')}`;
  const ate=hoje<'2027-04-30'?hoje:'2027-04-30';
  for(let i=0;i<100000;i+=1000){
   const {data,error}=await supabase.from('kidy_reativacao_eventos').select('codigo_cliente,codigo_representante,codigo_supervisor,data_compra,numero_pedido,confirmado,competencia,registrado_em').in('competencia',MESES).gte('data_compra','2026-11-09').lte('data_compra',ate).order('codigo_cliente').order('data_compra').order('codigo_representante').order('numero_pedido').order('registrado_em').range(i,i+999);
   if(error)throw error;
   eventos.push(...((data??[]) as Evento[]));
   if((data??[]).length<1000)break;
   if(i===99000)throw Error('Limite de eventos atingido.');
  }
  // Baseline congelada utilizada no indicador já existente; nunca usar toda a carteira atual.
  const ids=[...new Set(eventos.map(e=>cod(e.codigo_cliente)).filter(Boolean))];
  const elegiveis=new Set<string>();
  for(let i=0;i<ids.length;i+=100){
   const {data,error}=await supabase.from('kidy_reativacao_clientes').select('codigo_cliente').eq('competencia','2026-10-01').in('codigo_cliente',ids.slice(i,i+100));
   if(error)throw error;
   if((data??[]).length>=1000)throw Error('Baseline retornou registros em excesso.');
   for(const x of data??[])elegiveis.add(cod(x.codigo_cliente));
  }
  const safetech=await escopoSafetech();
  const agrupados=new Map<string,Evento[]>();
  for(const e of eventos){const id=cod(e.codigo_cliente);if(!elegiveis.has(id)||!codigoNoEscopoSafetech(safetech,id))continue;const a=agrupados.get(id)??[];a.push(e);agrupados.set(id,a);}
  const unicos:Real[]=[];
  for(const [cliente,es] of agrupados){
   es.sort((a,b)=>a.data_compra.localeCompare(b.data_compra));
   const data=es[0].data_compra;
   const primeiros=es.filter(e=>e.data_compra===data);
   const rs=[...new Set(primeiros.map(e=>oficial(e.codigo_representante)))];
   // Empate entre responsáveis: contabiliza nacionalmente, sem atribuição arbitrária.
   const r=rs.length===1?rs[0]:'';
   const s=r?supervisor(r)||cod(primeiros[0].codigo_supervisor):'';
   unicos.push({cliente,rep:r,sup:s,data,confirmado:es.some(e=>e.confirmado===true)});
  }
  const realizados=unicos.filter(e=>(competencia==='ACUMULADO'||e.data.slice(0,7)===competencia.slice(0,7))&&visivel(e.rep,e.sup));
  const total=realizados.length;
  const confirmados=realizados.filter(e=>e.confirmado).length;
  const rank=(campo:'rep'|'sup')=>{
   const m=new Map<string,number>();for(const e of realizados)m.set(e[campo],(m.get(e[campo])??0)+1);
   return [...m].map(([codigo,total])=>({codigo,nome:campo==='rep'?(cadastro(codigo)?.nome_rep||codigo||'Sem atribuição'):(sups.find(s=>s.codigo===codigo)?.nome||codigo||'Sem atribuição'),total})).sort((a,b)=>b.total-a.total||a.nome.localeCompare(b.nome,'pt-BR'));
  };
  let municipios:MunicipioMapeado[]=[];
  let semGeo=total;
  let avisoMapa='';
  if(total){
   try{
    const [carteira,base]=await Promise.all([carregarCarteira2027(),lerMapeamentoCache()]);
    const cidades=new Map<string,MunicipioMapeado|null>();
    for(const m of base.linhas){
     if(m.lat===null||m.lon===null||!Number.isFinite(m.lat)||!Number.isFinite(m.lon)||!/^\d{7}$/.test(m.cityKey))continue;
     const k=keyCity(m.uf,m.cidade);
     if(!cidades.has(k))cidades.set(k,m);
     else if(cidades.get(k)?.cityKey!==m.cityKey)cidades.set(k,null);
    }
    const clientes=new Map(carteira.clientes.map(c=>[cod(c.codigoCliente),c]));
    const pontos=new Map<string,MunicipioMapeado>();
    for(const e of realizados){
     const c=clientes.get(e.cliente);if(!c)continue;
     const geo=cidades.get(keyCity(c.uf,c.cidade));if(!geo)continue;
     const p=pontos.get(geo.cityKey)??{uf:geo.uf,cidade:geo.cidade,cityKey:geo.cityKey,rep:'',supervisor:'',lat:geo.lat,lon:geo.lon,populacao:geo.populacao,noTerritorio:false,clientes:0,positivados:0,pares:0,valor:0,situacao:'COM_VENDAS' as const};
     p.clientes++;p.positivados++;pontos.set(geo.cityKey,p);
    }
    municipios=[...pontos.values()];semGeo=total-municipios.reduce((n,m)=>n+m.clientes,0);
   }catch(e){console.error('[REATIVACAO DASH MAPA]',e);avisoMapa='Geolocalização indisponível; indicadores mantidos.';}
  }
  const {data:competencias,error:compErro}=await supabase.from('kidy_reativacao_competencias').select('competencia,status').in('competencia',MESES);
  if(compErro)throw compErro;
  const mesesConsiderados=MESES.filter(m=>(competencia==='ACUMULADO'||m===competencia)&&m<=ate);
  const homologado=mesesConsiderados.length>0&&mesesConsiderados.every(m=>(competencias??[]).some(c=>c.competencia===m&&cod(c.status).toUpperCase()==='VALIDADO'));
  return NextResponse.json({competencia,meta,total,confirmados,atingimento:meta&&meta>0?100*total/meta:null,faltam:meta===null?null:Math.max(0,meta-total),municipios,semGeo,avisoMapa,regionais:rank('sup'),representantes:rank('rep'),filtros:{supervisores:sups,representantes:reps},ultimaCompra:realizados.reduce((a,e)=>e.data>a?e.data:a,''),ultimaFonte:eventos.filter(e=>codigoNoEscopoSafetech(safetech,e.codigo_cliente)).reduce((a,e)=>e.data_compra>a?e.data_compra:a,''),atualizadoEm:new Date().toISOString(),homologado,fonteMeta:'Meta: META REATIVICAO.xlsx (espelho Supabase)',aviso:'Detecções de compra na campanha, clientes únicos pela primeira ocorrência; não equivalem a pontuação homologada.'},{headers:{'Cache-Control':'private, no-store'}});
 }catch(e){console.error('[REATIVACAO DASHBOARD]',e);return erro('Não foi possível consultar o painel de reativação. Verifique os logs do servidor.',500);}
}
