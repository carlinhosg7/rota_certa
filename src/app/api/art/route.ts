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
 if(!acessoGlobal(u))return NextResponse.json({erro:'Acesso restrito'},{status:403,headers});
 try{return NextResponse.json(await consultarArt(req.nextUrl.searchParams),{headers});}
 catch(e){console.error('[ART]',e);return NextResponse.json({erro:'Base ART indisponivel ou filtro invalido'},{status:503,headers});}
}
