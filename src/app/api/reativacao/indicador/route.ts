import { escopoSafetech, codigoNoEscopoSafetech } from "@/lib/safetech-carteira";
import { NextRequest, NextResponse } from "next/server";
import { validarToken } from "@/lib/auth";
import { representantesPermitidos, regionaisPermitidas } from "@/lib/escopo-acesso";
import { supabase } from "@/lib/supabase";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const codigo=(v:unknown)=>String(v??"").trim().replace(/\.0+$/,'');
type Item={codigo_cliente:string;representantes:unknown;supervisores:unknown;reativado:boolean;data_reativacao:string|null};
function codigos(v:unknown):string[]{return Array.isArray(v)?v.map(x=>codigo((x as {codigo?:unknown})?.codigo)).filter(Boolean):[];}
export async function GET(req:NextRequest){
 const token=req.cookies.get("kidy_session")?.value;
 if(!token)return NextResponse.json({erro:"Não autenticado"},{status:401});
 const usuario=await validarToken(token);
 if(!usuario)return NextResponse.json({erro:"Sessão inválida"},{status:401});
 try{
  const permitidos=await representantesPermitidos(usuario);
  const regionais=await regionaisPermitidas(usuario);
  const p=req.nextUrl.searchParams;
  const rep=codigo(p.get("representante")),sup=codigo(p.get("supervisor"));
  const grupo=(p.get("supervisoresGrupo")??"").split(",").map(codigo).filter(Boolean);
  if((rep&&permitidos!==null&&!permitidos.includes(rep))||(sup&&regionais!==null&&!regionais.has(sup))||
     (grupo.length&&regionais!==null&&grupo.some(x=>!regionais.has(x))))
   return NextResponse.json({erro:"Filtro não autorizado"},{status:403});
  // Fotografia de 27/10/2026, não uma competência homologada do mês atual.
  const linhas:Item[]=[];
  for(let inicio=0;inicio<20000;inicio+=1000){
   const {data,error}=await supabase.from("kidy_reativacao_clientes")
     .select("codigo_cliente,representantes,supervisores,reativado,data_reativacao")
     .eq("competencia","2026-10-01").order("codigo_cliente",{ascending:true}).range(inicio,inicio+999);
   if(error)throw error;
   linhas.push(...((data??[]) as Item[]));
   if((data??[]).length<1000)break;
   if(inicio>=19000)throw Error("Limite de histórico atingido");
  }
  const safetech=await escopoSafetech();
  const elegiveis=linhas.filter(x=>{
   if (!codigoNoEscopoSafetech(safetech,x.codigo_cliente)) return false;
   const r=codigos(x.representantes),s=codigos(x.supervisores);
   return (permitidos===null||r.some(a=>permitidos.includes(a))) &&
     (regionais===null||s.some(a=>regionais.has(a))) &&
     (!rep||r.includes(rep))&&(!sup||s.includes(sup))&&(!grupo.length||s.some(a=>grupo.includes(a)));
  });

  // Eventos de compra da campanha, separados da homologacao.
  type Evento = {
    codigo_cliente: string;
    codigo_representante: string;
    codigo_supervisor: string;
    confirmado: boolean;
  };

  const eventos: Evento[] = [];

  for (let offset = 0; offset < 20000; offset += 1000) {
    const {data, error} = await supabase
      .from("kidy_reativacao_eventos")
      .select("codigo_cliente,codigo_representante,codigo_supervisor,confirmado")
      .gte("competencia", "2026-11-01").lte("competencia", "2027-04-01")
      .order("codigo_cliente")
      .order("codigo_representante")
      .range(offset, offset + 999);

    if (error) throw error;

    eventos.push(...((data ?? []) as Evento[]));

    if ((data ?? []).length < 1000) break;
    if (offset >= 19000) throw Error("Limite de eventos atingido");
  }

  const elegiveisPorCodigo = new Map(linhas.map(x => [codigo(x.codigo_cliente), x]));
  const eventosVisiveis = eventos.filter(e => {
    if (!codigoNoEscopoSafetech(safetech,e.codigo_cliente)) return false;
    if (!elegiveisPorCodigo.has(codigo(e.codigo_cliente))) return false;
    const r = codigo(e.codigo_representante), s = codigo(e.codigo_supervisor);
    return (permitidos === null || permitidos.includes(r)) &&
      (regionais === null || regionais.has(s)) &&
      (!rep || r === rep) && (!sup || s === sup) &&
      (!grupo.length || grupo.includes(s));
  });
  const totalElegiveis = new Set([...elegiveis.map(x => codigo(x.codigo_cliente)), ...eventosVisiveis.map(e => codigo(e.codigo_cliente))]).size;
  const detectados = new Set(
    eventosVisiveis.map(e => codigo(e.codigo_cliente))
  ).size;

  const {data: competenciaAtual, error: erroCompetencia} = await supabase
    .from("kidy_reativacao_competencias")
    .select("status")
    .eq("competencia", "2026-11-01")
    .maybeSingle();

  if (erroCompetencia) throw erroCompetencia;

  const competenciaValidada =
    String(competenciaAtual?.status ?? "").toUpperCase() === "VALIDADO";

  const confirmados = new Set(
    eventosVisiveis
      .filter(e => e.confirmado)
      .map(e => codigo(e.codigo_cliente))
  ).size;

  const reativados = elegiveis.filter(x => x.reativado).length;

  return NextResponse.json({disponivel:true,competencia:"2026-10-01",referencia:"2026-10-27",
   elegiveis:totalElegiveis,reativados,detectados,confirmados,competenciaValidada,percentualDetectado:totalElegiveis?100*detectados/totalElegiveis:null,percentual:totalElegiveis?reativados*100/totalElegiveis:null,
   aviso:"Acompanhamento provisório desde 27/10/2026; reativação detectada por mudança de carteira, sem homologação."});
 }catch(e){console.error("[REATIVACAO INDICADOR]",e);return NextResponse.json({erro:"Indicador indisponível"},{status:500});}
}
