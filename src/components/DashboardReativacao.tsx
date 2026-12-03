'use client';
import {useEffect,useRef,useState} from 'react';
import type {MunicipioMapeado} from '@/lib/mapeamento-tipos';
import MapaReativacao from './MapaReativacao';
import s from './DashboardReativacao.module.css';
type Rank={codigo:string;nome:string;total:number};
type Dados={competencia:string;meta:number|null;total:number;confirmados:number;atingimento:number|null;faltam:number|null;municipios:MunicipioMapeado[];semGeo:number;avisoMapa:string;regionais:Rank[];representantes:Rank[];filtros:{supervisores:{codigo:string;nome:string}[];representantes:{codigo:string;nome:string;supervisor:string}[]};ultimaCompra:string;ultimaFonte:string;atualizadoEm:string;homologado:boolean;fonteMeta:string;aviso:string};
const MESES=[['ACUMULADO','Acumulado da campanha'],['2026-11-01','Novembro/2026'],['2026-12-01','Dezembro/2026'],['2027-01-01','Janeiro/2027'],['2027-02-01','Fevereiro/2027'],['2027-03-01','Março/2027'],['2027-04-01','Abril/2027']];
const num=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('pt-BR');
const pct=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
const dataBR=(d:string)=>d?d.slice(0,10).split('-').reverse().join('/'):'Sem registros';
export default function DashboardReativacao(){
 const [competencia,setCompetencia]=useState('ACUMULADO');
 const [sup,setSup]=useState('');const [rep,setRep]=useState('');
 const [dados,setDados]=useState<Dados|null>(null);const [erro,setErro]=useState('');const [loading,setLoading]=useState(true);
 const [filtros,setFiltros]=useState<Dados['filtros']>({supervisores:[],representantes:[]});
 const [selecionada,setSelecionada]=useState<string|null>(null);const [centralizar,setCentralizar]=useState(0);const [full,setFull]=useState(false);
 const el=useRef<HTMLElement>(null);
 useEffect(()=>{
  let ativo=true;let ctrl:AbortController|null=null;
  setDados(null);setErro('');setLoading(true);setSelecionada(null);
  async function carregar(){
   if(ctrl)return;
   const request=new AbortController();ctrl=request;
   const timer=window.setTimeout(()=>request.abort(),90000);
   try{
    const q=new URLSearchParams({competencia,supervisor:sup,representante:rep});
    const r=await fetch(`/api/gestao-reativacao/dashboard?${q}`,{cache:'no-store',credentials:'same-origin',signal:request.signal});
    const j=await r.json();if(!r.ok)throw Error(j.erro||`HTTP ${r.status}`);
    if(ativo){setDados(j);setFiltros(j.filtros);setErro('');}
   }catch(e){if(ativo)setErro(request.signal.aborted?'Tempo limite da consulta excedido.':e instanceof Error?e.message:'Falha na consulta.');}
   finally{window.clearTimeout(timer);ctrl=null;if(ativo)setLoading(false);}
  }
  void carregar();const interval=window.setInterval(carregar,300000);
  return()=>{ativo=false;ctrl?.abort();window.clearInterval(interval);};
 },[competencia,sup,rep]);
 useEffect(()=>{const fn=()=>{setFull(document.fullscreenElement===el.current);window.dispatchEvent(new Event('resize'));};document.addEventListener('fullscreenchange',fn);return()=>document.removeEventListener('fullscreenchange',fn);},[]);
 async function telaCheia(){try{if(document.fullscreenElement===el.current)await document.exitFullscreen();else await el.current?.requestFullscreen();}catch{setErro('Tela cheia indisponível neste navegador. Use F11.');}}
 const selecionado=dados?.municipios.find(m=>`${m.uf}|${m.cityKey}|${m.rep}`===selecionada);
 const max=Math.max(1,...(dados?.regionais.map(r=>r.total)??[]));
 const atual=dados?new Date(dados.atualizadoEm).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}):'—';
 const cards=[['META DE REATIVAÇÃO',num(dados?.meta),'Clientes a reativar',''],['JÁ REATIVADOS',num(dados?.total),dados?`${num(dados.confirmados)} com confirmação registrada`:'Clientes únicos',s.green],['% DE ATINGIMENTO',pct(dados?.atingimento),'Detectados / meta',s.orange],['FALTAM REATIVAR',num(dados?.faltam),'Para atingir a meta','']];
 return <section ref={el} className={s.dashboard} aria-label="Dashboard de reativação">
  <header className={s.header}><div><span className={s.brand}>KIDY SALES INTELLIGENCE</span><h1>Gestão de Reativação</h1><p>Conquiste Amostra 2027 · 09/11/2026 a 30/04/2027</p></div><button type="button" onClick={telaCheia}>{full?'Sair da tela cheia':'⛶ Tela cheia'}</button></header>
  <div className={s.filters}><select aria-label="Competência" value={competencia} onChange={e=>setCompetencia(e.target.value)}>{MESES.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select><select aria-label="Gestão regional" value={sup} onChange={e=>{setSup(e.target.value);setRep('')}}><option value="">Todas as regionais</option>{filtros.supervisores.map(x=><option key={x.codigo} value={x.codigo}>{x.nome}</option>)}</select><select aria-label="Representante" value={rep} onChange={e=>setRep(e.target.value)}><option value="">Todos os representantes</option>{filtros.representantes.filter(x=>!sup||x.supervisor===sup).map(x=><option key={x.codigo} value={x.codigo}>{x.codigo} - {x.nome}</option>)}</select><span className={s.status}>{loading?'Carregando…':erro?'Atenção: atualização indisponível':`Atualizado ${atual}`}</span></div>
  {erro&&<div className={s.error} role="alert">{erro}{dados?' · Mantida a última consulta bem-sucedida.':''}</div>}
  <div className={s.kpis}>{cards.map(([titulo,valor,nota,cor])=><article className={s.kpi} key={titulo}><small>{titulo}</small><strong className={cor}>{valor}</strong><span>{nota}</span></article>)}</div>
  <div className={s.main}>
   <article className={`${s.panel} ${s.mapPanel}`}><div className={s.panelTitle}><h2>Mapa de reativação por município</h2><button type="button" onClick={()=>{setCentralizar(x=>x+1);setSelecionada(null)}}>Centralizar</button></div><div className={s.mapHost}>{dados&&<MapaReativacao linhas={dados.municipios} selecionada={selecionada} aoSelecionar={setSelecionada} centralizar={centralizar} uf=""/>}{!dados&&<div className={s.empty}>{loading?'Carregando mapa…':'Mapa indisponível'}</div>}</div><div className={s.mapFoot}><span>{selecionado?`${selecionado.cidade}/${selecionado.uf} · ${num(selecionado.clientes)} reativados`:`${num(dados?.municipios.length)} municípios com reativações`}</span><span>{dados?.avisoMapa|| (dados?.semGeo?`${num(dados.semGeo)} sem coordenadas`:'● Municípios com reativações')}</span></div></article>
   <div className={s.right}>
    <article className={s.panel}><div className={s.panelTitle}><h2>Evolução da meta</h2></div><div className={s.body}><div className={s.split}><span>Realizado</span><b>{num(dados?.total)} de {num(dados?.meta)}</b></div><div className={s.track}><i style={{width:`${Math.min(100,dados?.atingimento??0)}%`}}/></div><div className={s.split}><small>09/11/2026</small><small>30/04/2027</small></div></div></article>
    <article className={`${s.panel} ${s.ranking}`}><div className={s.panelTitle}><h2>Reativações por regional</h2></div><div className={s.rankBody}>{dados?.regionais.length?dados.regionais.map(r=><div className={s.rank} key={r.codigo}><span title={r.nome}>{r.nome}</span><div className={s.bar}><i style={{width:`${100*r.total/max}%`}}/></div><b>{num(r.total)}</b></div>):<div className={s.empty}> {loading?'Carregando…':'Sem reativações no recorte'}</div>}</div></article>
    <article className={s.panel}><div className={s.panelTitle}><h2>Destaque por representante</h2></div><div className={s.body}>{dados?.representantes.length?dados.representantes.slice(0,3).map((r,i)=><div className={s.rep} key={r.codigo}><span>{i+1}º</span><strong title={r.nome}>{r.codigo?`${r.codigo} · `:''}{r.nome}</strong><b>{num(r.total)} clientes</b></div>):<div className={s.empty}>{loading?'Carregando…':'Sem reativações no recorte'}</div>}</div></article>
   </div>
  </div>
  <footer className={s.footer}><span>{dados?`${dados.homologado?'Competências validadas':'Acompanhamento preliminar · sem homologação'} · Última compra na fonte: ${dataBR(dados.ultimaFonte)}`:'Acompanhamento da campanha'}</span><span>{dados?.fonteMeta||'Metas oficiais'} · Atualização a cada 5 min</span></footer>
 </section>;
}
