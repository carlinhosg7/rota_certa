import { giselleB2B } from '@/lib/giselle-b2b';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {validarToken} from '@/lib/auth';
import {acessoGlobal} from '@/lib/escopo-acesso';
import Sidebar from '@/components/Sidebar';
import MapeamentoClient from '@/components/MapeamentoClient';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export default async function MapeamentoPage(){
 const token=(await cookies()).get('kidy_session')?.value;
 const u=token?await validarToken(token):null;
 if(!u)redirect('/');
 if((!acessoGlobal(u) && !giselleB2B(u)))redirect('/');
 return <div className="app-shell">
  <Sidebar nome={String(u.nome||u.usuario||'Usuário')} perfil={String(u.perfil||'')} usuario={String(u.usuario||'')}/>
  <main className="content">
    <header className="topbar"><div><span className="eyebrow">INTELIGÊNCIA TERRITORIAL</span><h1>Mapeamento Comercial</h1><p>Cobertura de municípios e tempo estimado para atender toda a carteira · Nov/2026 — Abr/2027</p></div></header>
    <MapeamentoClient/>
  </main>
 </div>;
}
