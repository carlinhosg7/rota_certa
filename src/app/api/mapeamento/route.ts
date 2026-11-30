import {carregarRepresentantesMapeamento} from '@/lib/mapeamento-representantes-cache';
import {lerMapeamentoCache} from '@/lib/mapeamento-cache';
import {NextRequest,NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {validarToken} from '@/lib/auth';
import {representantesPermitidos,regionaisPermitidas,acessoGlobal} from '@/lib/escopo-acesso';
import {obterEscopoPrepostoCarteira} from '@/lib/escopo-preposto-carteira';
import {normalizarRepresentante} from '@/lib/representantes-oficiais';
import {diasDecorridos,diasParaCarteira,DIAS_TOTAL,dataSP} from '@/lib/mapeamento-calendario';
import type {BaseMapeamento,ResumoMapeamento} from '@/lib/mapeamento-tipos';


export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest) {
 // PERFORMANCE_MAPEAMENTO_V1
 const inicioTotal=Date.now();
 async function medir<T>(nome:string,fn:()=>Promise<T>):Promise<T>{
    const inicio=Date.now();
    console.info(`[MAPEAMENTO PERF] INICIO ${nome}`);
    try {
        return await fn();
    } finally {
        console.info(`[MAPEAMENTO PERF] ${nome}: ${Date.now()-inicio} ms`);
    }
 }
 try {
  const token=(await cookies()).get('kidy_session')?.value;
  const u=token?await medir("AUTENTICACAO",()=>validarToken(token)):null;
  if(!u)return NextResponse.json({erro:'Não autenticado'},{status:401});
  if(!['ADMIN','ADMINISTRADOR','DIRETOR'].includes(String(u.perfil||'').trim().toUpperCase()))return NextResponse.json({erro:'Acesso restrito a administradores e diretores'},{status:403});
  // O cache agregado nao permite isolar clientes individualmente designados a prepostos.
  // Negar em vez de revelar indicadores de toda a carteira do titular.
  const perfil=String(u.perfil||'').toUpperCase();
  const login=String(u.usuario||'').trim().toLowerCase();
  const parecePreposto=['REPRESENTANTE','REP'].includes(perfil) && (/^\d{5,}$/.test(login)||login==='demo.rep3');
  if(parecePreposto || await medir("ESCOPO_PREPOSTO",()=>obterEscopoPrepostoCarteira(u)))return NextResponse.json({erro:'Mapeamento individual de prepostos ainda não disponível'},{status:403});
  const reps=await medir("ESCOPO_REPRESENTANTES",()=>representantesPermitidos(u));
  const sups=await medir("ESCOPO_REGIONAIS",()=>regionaisPermitidas(u));
  const repParam=(req.nextUrl.searchParams.get('representante')||'').trim();
  const uf=(req.nextUrl.searchParams.get('uf')||'').trim().toUpperCase();
  const situacao=(req.nextUrl.searchParams.get('situacao')||'').trim();
  const supervisor=(req.nextUrl.searchParams.get('supervisor')||'').trim();
  const mapa=await medir("CADASTRO_REPRESENTANTES",()=>carregarRepresentantesMapeamento());
  const oficial=(v:string)=>normalizarRepresentante(v,mapa).codigo;
  const repOficial=repParam?oficial(repParam):'';
  let escopoReps:Set<string>|null=reps===null?null:new Set(reps.map(oficial));
  if(['REPRESENTANTE','REP'].includes(perfil)){
    const usuario=String(u.codigo_representante||u.usuario||'').trim();
    const cod=oficial(usuario);
    if(!mapa.cadastro.get(cod)?.ativo)return NextResponse.json({erro:'Representante sem cadastro ativo'},{status:403});
    escopoReps=new Set([cod]);
  }
  if(repOficial && escopoReps!==null && !escopoReps.has(repOficial))return NextResponse.json({erro:'Representante não autorizado'},{status:403});
  if(supervisor && sups!==null && !sups.has(supervisor))return NextResponse.json({erro:'Regional não autorizada'},{status:403});
  const base=await medir("CACHE_SUPABASE",()=>lerMapeamentoCache());
  if(!Array.isArray(base.linhas)||!Array.isArray(base.resumo))throw new Error('Estrutura do mapeamento inválida');
  const visible=(r:{rep:string;supervisor:string})=>{
    if(!r.rep)return acessoGlobal(u);
    if(escopoReps!==null&&!escopoReps.has(oficial(r.rep)))return false;
    if(sups!==null&&!sups.has(r.supervisor))return false;
    return true;
  };
  const hoje=dataSP();
  // Taxas mudam ao longo da colecao, ate gerar nova materializacao diariamente.
  // Um cache atrasado nao deve inventar positivacoes; expor sua data de referencia.
  const dias=diasDecorridos(base.referencia);
  const resumos=base.resumo.filter(visible).filter(r=>!repOficial||r.rep===repOficial).filter(r=>!supervisor||r.supervisor===supervisor)
    .map((r):ResumoMapeamento=>({...r,diasDecorridos:dias,mediaDia:dias?r.positivados/dias:0,diasNecessarios:diasParaCarteira(r.clientes,r.positivados,dias),diasRestantes:r.positivados&&dias?Math.max(0,Math.ceil(r.clientes*dias/r.positivados)-dias):null}));
  const linhas=base.linhas.filter(visible)
    .filter(r=>!repOficial||r.rep===repOficial).filter(r=>!supervisor||r.supervisor===supervisor)
    .filter(r=>!uf||r.uf===uf).filter(r=>!situacao||r.situacao===situacao);
  // Nunca retornar dados de clientes ou vendas individuais ao navegador.
  console.info(`[MAPEAMENTO PERF] TOTAL ANTES DA RESPOSTA: ${Date.now()-inicioTotal} ms`); return NextResponse.json({referencia:base.referencia,geradoEm:base.geradoEm,hoje,diasTotais:DIAS_TOTAL,linhas,resumos,diagnostico:{totalGeocodificado:linhas.filter(r=>r.lat!==null&&r.lon!==null).length}});
 }catch(e){console.error('[MAPEAMENTO]',e);return NextResponse.json({erro:'Falha no mapeamento ou base ainda não gerada'},{status:500})}
}
