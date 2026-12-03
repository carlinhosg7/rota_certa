'use client';

import { useEffect, useRef, useState } from 'react';
import type { MunicipioMapeado } from '@/lib/mapeamento-tipos';
import './MapaTerritorial.css';

type Props = {
  linhas: MunicipioMapeado[];
  selecionada: string | null;
  aoSelecionar: (chave: string) => void;
  centralizar: number;
  uf: string;
};
const BASE = 'https://cdn.jsdelivr.net/gh/henriquemalvar/br-geojson@main/dist';
const CORES: Record<string,string> = {COM_VENDAS:'#f7941d', SEM_VENDAS:'#f5b82e', SEM_CLIENTES:'#ee6362'};
const chave=(m:MunicipioMapeado)=>`${m.uf}|${m.cityKey}|${m.rep}`;
const normal=(v:unknown)=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
type Leaflet = any;
let biblioteca:Promise<Leaflet>|null=null;
function carregarLeaflet():Promise<Leaflet>{
 if(typeof window==='undefined') return Promise.reject(new Error('Mapa disponivel apenas no navegador'));
 const global=window as typeof window & {L?:Leaflet};
 if(global.L)return Promise.resolve(global.L);
 if(biblioteca)return biblioteca;
 biblioteca=new Promise<Leaflet>((resolve,reject)=>{
   if(!document.querySelector('link[data-kidy-leaflet]')){
     const css=document.createElement('link');css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';css.setAttribute('data-kidy-leaflet','1');document.head.appendChild(css);
   }
   const ja=document.querySelector('script[data-kidy-leaflet]') as HTMLScriptElement|null;
   const js=ja??document.createElement('script');
   js.addEventListener('load',()=>global.L?resolve(global.L):reject(new Error('Biblioteca do mapa indisponivel')),{once:true});
   js.addEventListener('error',()=>reject(new Error('Nao foi possivel carregar o Leaflet')),{once:true});
   if(!ja){js.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';js.async=true;js.setAttribute('data-kidy-leaflet','1');document.head.appendChild(js)}
 });
 biblioteca=biblioteca.catch(e=>{biblioteca=null;throw e});
 return biblioteca;
}

export default function MapaReativacao({linhas,selecionada,aoSelecionar,centralizar,uf}:Props){
 const el=useRef<HTMLDivElement>(null);
 const mapa=useRef<Leaflet|null>(null);
 const camadaPontos=useRef<Leaflet|null>(null);
 const camadaLimites=useRef<Leaflet|null>(null);
 const camadaEstados=useRef<Leaflet|null>(null);
 const marcadorSelecionado=useRef<Leaflet|null>(null);
 const atualizar=useRef<(z?:boolean)=>void>(()=>{});
 const linhasRef=useRef(linhas);
 const selecionarRef=useRef(aoSelecionar);
 const selecionadaRef=useRef(selecionada);
 const ufRef=useRef(uf);
 const geoCache=useRef(new Map<string,unknown>());
 const requisicao=useRef(0);
 const [erro,setErro]=useState('');
 const [legenda,setLegenda]=useState('Limites municipais ao aproximar ou filtrar uma UF');
 linhasRef.current=linhas;
 selecionarRef.current=aoSelecionar;
 selecionadaRef.current=selecionada;
 ufRef.current=uf;

 useEffect(()=>{
  let ativo=true;
  carregarLeaflet().then(L=>{
   if(!ativo||!el.current)return;
   const m=L.map(el.current,{zoomControl:true,preferCanvas:true,minZoom:3,maxZoom:17,worldCopyJump:false});
   mapa.current=m;
   L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,attribution:'© OpenStreetMap contributors',detectRetina:false
   }).addTo(m);
   camadaEstados.current=L.geoJSON(null,{style:{color:'#526c80',weight:1.4,fill:false,opacity:.75},interactive:false}).addTo(m);
   camadaLimites.current=L.geoJSON(null,{style:{color:'#53768e',weight:.75,fillOpacity:0,opacity:.65},interactive:true}).addTo(m);
   camadaPontos.current=L.layerGroup().addTo(m);
   m.setView([-15.7,-53.1],4);
   fetch(`${BASE}/estados.geojson`).then(r=>{if(!r.ok)throw Error('Falha ao carregar estados');return r.json()}).then(g=>{if(ativo)camadaEstados.current?.addData(g)}).catch(()=>{});

   const carregarLimites=async()=>{
    const zoom=m.getZoom();
    const f=ufRef.current;
    let ufs:string[]=[];
    if(f)ufs=[f];
    else if(zoom>=7){
      const b=m.getBounds();
      ufs=[...new Set(linhasRef.current.filter(x=>x.lat!=null&&x.lon!=null&&b.contains([x.lat,x.lon])).map(x=>x.uf))].slice(0,3);
    }
    if(!ufs.length){camadaLimites.current?.clearLayers();setLegenda('Aproxime ou selecione um estado para ver os limites municipais');return}
    const seq=++requisicao.current;
    setLegenda('Carregando limites municipais…');
    try{
      const colecoes=await Promise.all(ufs.map(async estado=>{
        if(geoCache.current.has(estado))return geoCache.current.get(estado);
        const r=await fetch(`${BASE}/municipios/${estado}.geojson`);
        if(!r.ok)throw new Error(`Malha de ${estado} indisponivel`);
        const geo=await r.json();geoCache.current.set(estado,geo);return geo;
      }));
      if(!ativo||seq!==requisicao.current)return;
      const layer=camadaLimites.current;
      layer.clearLayers();
      const indice=new Map<string,MunicipioMapeado[]>();
      for(const c of linhasRef.current){const k=`${c.uf}|${normal(c.cidade)}`;indice.set(k,[...(indice.get(k)??[]),c])}
      for(const collection of colecoes){
        L.geoJSON(collection,{
          style:(feature:any)=>{
            const p=feature?.properties??{};
            const registro=indice.get(`${p.uf||f}|${normal(p.nome)}`)?.[0];
            return {color:'#65809a',weight:.9,opacity:.85,fillColor:registro?CORES[registro.situacao]:'#bac6cf',fillOpacity:registro?.situacao==='COM_VENDAS' ? 0.29 : registro?.situacao==='SEM_VENDAS' ? 0.24 : registro?.situacao==='SEM_CLIENTES' ? 0.19 : 0.03};
          },
          onEachFeature:(feature:any,poligono:any)=>{
            const p=feature?.properties??{};
            const nome=p.nome||'Município';
            const registros=indice.get(`${p.uf||f}|${normal(nome)}`)??[];
            const nomeUF=p.uf||f;
            poligono.bindTooltip(`${nome} / ${nomeUF}`,{sticky:true,direction:'top'});
            poligono.on('click',()=>{if(registros.length)selecionarRef.current(chave(registros[0]))});
          }
        }).eachLayer((l:any)=>layer.addLayer(l));
      }
      setLegenda(`${ufs.join(', ')} • limites municipais visíveis • aproxime para ler os nomes`);
    }catch(e){if(ativo&&seq===requisicao.current)setLegenda('Limites indisponíveis; mapa de ruas e cidades permanece ativo')}
   };
   let timer:ReturnType<typeof setTimeout>|undefined;
   m.on('moveend',()=>{clearTimeout(timer);timer=setTimeout(carregarLimites,240)});
   atualizar.current=(enquadrar=true)=>{
      const grupo=camadaPontos.current;grupo.clearLayers();
      marcadorSelecionado.current=null;
      const pontos=linhasRef.current.filter(x=>x.lat!=null&&x.lon!=null&&Number.isFinite(x.lat)&&Number.isFinite(x.lon));
      const coords:[number,number][]=[];
      for(const c of pontos){
        const latlon:[number,number]=[c.lat!,c.lon!];coords.push(latlon);
        const selecionado=chave(c)===selecionadaRef.current;
        const mk=L.circleMarker(latlon,{radius:Math.min(24, (selecionado?7:5)+Math.sqrt(c.clientes)*2.5),color:selecionado?'#162a42':'#fff',weight:selecionado?2.4:1.15,fillColor:CORES[c.situacao],fillOpacity:.95});
        const tip=document.createElement("span");tip.textContent=`${c.cidade}/${c.uf} - ${c.clientes} clientes reativados`;mk.bindTooltip(tip,{sticky:true});
        mk.on('click',()=>selecionarRef.current(chave(c)));
        mk.addTo(grupo);
        if(selecionado)marcadorSelecionado.current=mk;
      }
      if(enquadrar&&coords.length){
       const b=L.latLngBounds(coords);
       if(coords.length===1)m.setView(coords[0],11);
       else m.fitBounds(b.pad(.13),{maxZoom:11,animate:false});
      }
      void carregarLimites();
   };
   atualizar.current(true);
  }).catch(e=>{if(ativo)setErro(e instanceof Error?e.message:String(e))});
  return()=>{ativo=false;++requisicao.current;mapa.current?.remove();mapa.current=null;atualizar.current=()=>{}};
 },[]);
 useEffect(()=>{if(mapa.current)atualizar.current(true)},[linhas,uf,centralizar]);
 useEffect(()=>{if(mapa.current)atualizar.current(false)},[selecionada]);
 return <div className="km-leaflet-conteudo">
  {erro?<div className="km-geo-erro">{erro}. Verifique a conexão de internet e o acesso aos mapas.</div>:null}
  <div ref={el} className="km-leaflet-mapa" aria-label="Mapa municipal com ruas, limites geográficos, nomes e clientes"/>
  <div className="km-geo-nota">{legenda}</div>
 </div>;
}
