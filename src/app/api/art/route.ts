import { representantesPermitidos } from '@/lib/escopo-acesso';
import { giselleB2B } from '@/lib/giselle-b2b';
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { validarToken } from '@/lib/auth';
import { acessoGlobal } from '@/lib/escopo-acesso';
import { consultarArt } from '@/lib/art-local';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){
 const headers={'Cache-Control':'private, no-store, max-age=0'};
 const token=(await cookies()).get('kidy_session')?.value;
 const u=token?await validarToken(token):null;
 if(!u)return NextResponse.json({erro:'Nao autenticado'},{status:401,headers});
 if((!acessoGlobal(u) && !giselleB2B(u)))return NextResponse.json({erro:'Acesso restrito'},{status:403,headers});
 try{
  const reps=giselleB2B(u)?await representantesPermitidos(u):null;
  if(giselleB2B(u) && (!reps || !reps.length))return NextResponse.json({erro:'Sem representantes B2B autorizados'},{status:403,headers});
  return NextResponse.json(await consultarArt(req.nextUrl.searchParams,reps===null?null:new Set(reps)),{headers});
 }
 catch(e){console.error('[ART]',e);return NextResponse.json({erro:'Base ART indisponivel ou filtro invalido'},{status:503,headers});}
}
