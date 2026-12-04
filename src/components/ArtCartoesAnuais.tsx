'use client';
import {useEffect,useState} from 'react';
type Anual={ano:number;lucratividade:number|null};
const ANOS=[2025,2026,2027];
export default function ArtCartoesAnuais({supervisor='',representante='',uf='',bloqueado=false}:{supervisor?:string;representante?:string;uf?:string;bloqueado?:boolean}){
 const q=new URLSearchParams({modo:'mapa-anual',supervisor,representante,uf}).toString();
 const [estado,setEstado]=useState<{q:string;dados:Anual[];erro:boolean}|null>(null);
 useEffect(()=>{
  if(bloqueado)return;
  const ctrl=new AbortController();
  fetch('/api/art?'+q,{cache:'no-store',signal:ctrl.signal}).then(async r=>{if(!r.ok)throw Error('ART indisponivel');const d=await r.json();if(!Array.isArray(d.anos))throw Error('Resposta invalida');return d.anos as Anual[];}).then(d=>{if(!ctrl.signal.aborted)setEstado({q,dados:d,erro:false});}).catch(()=>{if(!ctrl.signal.aborted)setEstado({q,dados:[],erro:true});});
  return()=>ctrl.abort();
 },[q,bloqueado]);
 const atual=estado?.q===q?estado:null;
 return <div aria-label="Lucratividade anual ART" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 150px),1fr))',gap:10,marginBottom:12}}>{ANOS.map(ano=>{
  const v=bloqueado?null:atual?.dados.find(a=>a.ano===ano)?.lucratividade??null;
  const nota=bloqueado?'Remova a busca ou classificação':!atual?'Consultando…':atual.erro?'Indisponível':v===null?'Sem base':'Lucratividade anual';
  return <article key={ano} className="km-card"><div className="km-card-label">ART {ano}</div><div className="km-card-num" style={{color:v===null||v===0?'#64748b':v<0?'#b91c1c':'#15803d'}}>{v===null?'—':v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%'}</div><div className="km-card-nota">{nota}</div></article>;
 })}</div>;
}
