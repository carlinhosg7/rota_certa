import { giselleB2B } from '@/lib/giselle-b2b';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {validarToken} from '@/lib/auth';
import {acessoGlobal} from '@/lib/escopo-acesso';
import Sidebar from '@/components/Sidebar';
import ArtPainel from '@/components/ArtPainel';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export default async function ArtPage(){
 const token=(await cookies()).get('kidy_session')?.value;
 const u=token?await validarToken(token):null;
 if(!u||(!acessoGlobal(u) && !giselleB2B(u)))redirect('/');
 return <div className="app-shell"><Sidebar nome={String(u.nome||u.usuario||'Usuário')} perfil={String(u.perfil||'')} usuario={String(u.usuario||'')}/><main className="content"><header className="topbar"><div><span className="eyebrow">INTELIGÊNCIA FINANCEIRA</span><h1>ART — Rentabilidade de Pedidos</h1><p>Entrada de pedidos · Base financeira</p></div></header><ArtPainel/></main></div>;
}
