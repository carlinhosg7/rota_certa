'use client';

import { useEffect, useMemo, useState } from 'react';
import type { MunicipioMapeado, ResumoMapeamento, ColecaoHistorica } from '@/lib/mapeamento-tipos';
import { calcularProjecao } from '@/lib/mapeamento-projecao';
import './MapeamentoPainel.css';
import MapaTerritorial from './MapaTerritorial';
import KidyDataLoading from './KidyDataLoading';
import ArtCartoesAnuais from './ArtCartoesAnuais';

type Resposta = { referencia:string; geradoEm:string; hoje:string; diasTotais:number; linhas:MunicipioMapeado[]; resumos:ResumoMapeamento[]; erro?:string };
type Situacao = MunicipioMapeado['situacao'];
type Visao = 'municipios' | 'resumo';
const COR:Record<Situacao,string> = { COM_VENDAS:'#0f9d73', SEM_VENDAS:'#f5b82e', SEM_CLIENTES:'#ee6362' };
const ROTULO:Record<Situacao,string> = { COM_VENDAS:'Com vendas', SEM_VENDAS:'Com clientes, sem vendas', SEM_CLIENTES:'Sem clientes' };
const FORMATO = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:0});
const FORMATODEC = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
const BRL = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const inteiro=(n:number)=>FORMATO.format(n);
const decimal=(n:number)=>FORMATODEC.format(n);
const dias=(n:number|null)=>n===null?'Sem ritmo':`${n.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})} dias`;
const cod=(v:string)=>v.trim().replace(/\.0+$/,'');
const opt = (v:string)=>v||'Não atribuído';
const podeLocalizar=(m:MunicipioMapeado)=>m.lat!==null&&m.lon!==null&&Number.isFinite(m.lat)&&Number.isFinite(m.lon);
const keyCidade=(c:MunicipioMapeado)=>`${c.uf}|${c.cityKey}|${c.rep}`;
const inputStyle:React.CSSProperties={width:'100%'};

type Ponto={m:MunicipioMapeado;x:number;y:number};
// Longitude/latitude em Mercator, preservando a geografia real dos pontos.
function projetar(m:MunicipioMapeado){
 const longitude=m.lon!;
 const latitude=Math.max(-85,Math.min(85,m.lat!));
 const rad=latitude*Math.PI/180;
 return {x:longitude, y:-Math.log(Math.tan(Math.PI/4+rad/2))*180/Math.PI};
}
function caixa(pontos:Ponto[]){
 if(!pontos.length)return {x:-76,y:-7,width:43,height:45};
 let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
 for(const p of pontos){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y)}
 const dx=Math.max(maxX-minX,1.2),dy=Math.max(maxY-minY,1.2);
 const margemX=Math.max(dx*.09,.7),margemY=Math.max(dy*.1,.7);
 const w=dx+2*margemX,h=dy+2*margemY;
 // Projeção em viewport largo para aproveitar o painel, sem recortar municípios.
 const proporcao=1.65;
 if(w/h<proporcao){const ajustado=h*proporcao;return {x:minX-margemX-(ajustado-w)/2,y:minY-margemY,width:ajustado,height:h}}
 const ajustado=w/proporcao;
 return {x:minX-margemX,y:minY-(ajustado-dy)/2,width:w,height:ajustado};
}
export default function MapeamentoClient(){
 const [dados,setDados]=useState<Resposta|null>(null);
 const [erro,setErro]=useState('');
 const [carregando,setCarregando]=useState(true);
 const [tentativa,setTentativa]=useState(0);
 const [uf,setUf]=useState('');
 const [supervisor,setSupervisor]=useState('');
 const [rep,setRep]=useState('');
 const [situacao,setSituacao]=useState('');
 const [busca,setBusca]=useState('');
 const [aba,setAba]=useState<Visao>('municipios');
 const [pagina,setPagina]=useState(0);
 const [selecionada,setSelecionada]=useState<string|null>(null);
 const [zoom,setZoom]=useState(1);
 const [deslocamento,setDeslocamento]=useState({x:0,y:0});
 const [exibirMapa,setExibirMapa]=useState(true);

 useEffect(()=>{
    const ctrl = new AbortController();

    let expirou = false;

    setCarregando(true);
    setErro('');
    setDados(null);

    const timer = window.setTimeout(()=>{
        expirou = true;
        ctrl.abort();
        setErro('A consulta excedeu o limite de 60 segundos.');
        setDados(null);
        setCarregando(false);
    },60000);

    const p = new URLSearchParams();

    if(uf)p.set('uf',uf);
    if(supervisor)p.set('supervisor',supervisor);
    if(rep)p.set('representante',rep);
    if(situacao)p.set('situacao',situacao);

    const inicio = performance.now();

    fetch(`/api/mapeamento?${p.toString()}`,{
        cache:'no-store',
        signal:ctrl.signal
    })
    .then(async r=>{
        const body=await r.json();

        console.info(
            '[KIDY MAPEAMENTO] API:',
            Math.round(performance.now()-inicio),
            'ms'
        );

        if(!r.ok)throw new Error(body.erro||`Erro HTTP ${r.status}`);

        return body as Resposta;
    })
    .then(r=>{
        if(!ctrl.signal.aborted)setDados(r);
    })
    .catch(e=>{
        if(!ctrl.signal.aborted&&!expirou){
            setErro(e instanceof Error?e.message:String(e));
            setDados(null);
        }
    })
    .finally(()=>{
        window.clearTimeout(timer);

        if(!ctrl.signal.aborted)setCarregando(false);
    });

    return ()=>{
        window.clearTimeout(timer);
        ctrl.abort();
    };

 },[uf,supervisor,rep,situacao,tentativa]);
 useEffect(()=>{setPagina(0);setSelecionada(null);setZoom(1);setDeslocamento({x:0,y:0})},[uf,supervisor,rep,situacao,busca,aba]);
 const linhas=dados?.linhas??[];
 const resumos=dados?.resumos??[];
 const ufOpcoes=useMemo(()=>[...new Set(linhas.map(x=>x.uf).filter(Boolean))].sort(),[linhas]);
 const supOpcoes=useMemo(()=>[...new Set(resumos.map(x=>x.supervisor).filter(Boolean))].sort(),[resumos]);
 const repOpcoes=useMemo(()=>[...new Set(resumos.map(x=>x.rep).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true})),[resumos]);
 const filtradas=useMemo(()=>{
  const termo=busca.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();
  return !termo?linhas:linhas.filter(x=>[x.cidade,x.uf,x.rep].some(v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().includes(termo)));
 },[linhas,busca]);
 const totais=useMemo(()=>{
  const a={cidades:0,clientes:0,positivados:0,pares:0,valor:0,COM_VENDAS:0,SEM_VENDAS:0,SEM_CLIENTES:0};
  const municipios=new Map<string,{clientes:number;positivados:number}>();
  for(const c of filtradas){
   a.clientes+=c.clientes;a.positivados+=c.positivados;a.pares+=c.pares;a.valor+=c.valor;
   if(!/^\d{7}$/.test(c.cityKey))continue;
   const m=municipios.get(c.cityKey)||{clientes:0,positivados:0};
   m.clientes+=c.clientes;m.positivados+=c.positivados;municipios.set(c.cityKey,m);
  }
  a.cidades=municipios.size;
  for(const m of municipios.values())a[m.positivados>0?'COM_VENDAS':m.clientes>0?'SEM_VENDAS':'SEM_CLIENTES']++;
  return a;
 },[filtradas]);
 const pontos=useMemo<Ponto[]>(()=>filtradas.filter(podeLocalizar).map(m=>({m,...projetar(m)})),[filtradas]);
 const bounds=useMemo(()=>caixa(pontos),[pontos]);
 const view=useMemo(()=>({x:bounds.x+bounds.width*(1-1/zoom)/2+deslocamento.x,y:bounds.y+bounds.height*(1-1/zoom)/2+deslocamento.y,width:bounds.width/zoom,height:bounds.height/zoom}),[bounds,zoom,deslocamento]);
 const escala=Math.min(900/view.width,560/view.height);
 const px=(x:number)=>((x-view.x)*escala)+(900-view.width*escala)/2;
 const py=(y:number)=>((y-view.y)*escala)+(560-view.height*escala)/2;
 const selecionado=useMemo(()=>filtradas.find(c=>keyCidade(c)===selecionada)||null,[filtradas,selecionada]);
 const listaUF=useMemo(()=>{
  const mapa=new Map<string,{uf:string;rep:string;supervisor:string;cidades:number;comVendas:number;semVendas:number;semClientes:number;clientes:number;positivados:number;diasNecessarios:number|null}>();
  for(const c of filtradas){
   const k=`${c.uf}|${c.rep}`;
   let r=mapa.get(k);
   if(!r){r={uf:c.uf,rep:c.rep,supervisor:c.supervisor,cidades:0,comVendas:0,semVendas:0,semClientes:0,clientes:0,positivados:0,diasNecessarios:null};mapa.set(k,r)}
   r.clientes+=c.clientes;r.positivados+=c.positivados;
   if(!/^\d{7}$/.test(c.cityKey))continue;
   r.cidades++;
   if(c.situacao==='COM_VENDAS')r.comVendas++;
   if(c.situacao==='SEM_VENDAS')r.semVendas++;
   if(c.situacao==='SEM_CLIENTES')r.semClientes++;
  }
  for(const x of mapa.values()){
   const r=resumos.find(v=>cod(v.rep)===cod(x.rep));
   const diasDecorridos=r?.diasDecorridos??0;
   x.diasNecessarios=x.clientes>0&&x.positivados>=x.clientes?0:x.positivados>0&&diasDecorridos>0?(x.positivados/diasDecorridos)*Math.max(0,x.clientes-x.positivados):null;
  }
  return [...mapa.values()].sort((a,b)=>a.uf.localeCompare(b.uf)||a.rep.localeCompare(b.rep,'pt-BR',{numeric:true}));
 },[filtradas,resumos]);
 const lista=aba==='municipios'?filtradas:listaUF;
 const paginas=Math.max(1,Math.ceil(lista.length/40));
 const paginaAtual=Math.min(pagina,paginas-1);
 const ritmo=rep?resumos.find(r=>cod(r.rep)===cod(rep)):null;
 const nomeTerritorio=rep?`Representante ${rep}`:uf?`Estado ${uf}`:supervisor?`Supervisor ${supervisor}`:'Brasil • Visão comercial';
 const cidadesGeo=new Set(pontos.map(p=>p.m.cityKey).filter(k=>/^\d{7}$/.test(k))).size;
 const naoGeo=filtradas.length-pontos.length;
 const taxa=totais.clientes>0?totais.positivados/totais.clientes*100:0;
 const historicoFiltrado=useMemo<ColecaoHistorica[]|undefined>(()=>{
  const modelo=filtradas.find(x=>x.historico?.length===4)?.historico;
  if(!modelo)return undefined;
  return modelo.map(h=>({...h,positivados:filtradas.reduce((s,m)=>s+(m.historico?.find(a=>a.id===h.id)?.positivados||0),0)}));
 },[filtradas]);
 const diasAteAgora=ritmo?.diasDecorridos??resumos[0]?.diasDecorridos??0;
 const mediaCarteira=diasAteAgora>0?totais.positivados/diasAteAgora:0;
 const pendentesCarteira=Math.max(0,totais.clientes-totais.positivados);
 const diasCarteira=pendentesCarteira===0?0:mediaCarteira>0?mediaCarteira*pendentesCarteira:null;
 const analiseClientes=selecionado?.clientes??totais.clientes;
 const analisePositivados=selecionado?.positivados??totais.positivados;
 const analiseHistorico=selecionado?.historico??historicoFiltrado;
 const previsao=useMemo(()=>calcularProjecao(analiseClientes,analisePositivados,diasAteAgora,dados?.diasTotais??0,analiseHistorico),[analiseClientes,analisePositivados,diasAteAgora,dados?.diasTotais,analiseHistorico]);
 function exportar(){
  const cab=['UF','Supervisor','Representante','Município','Situação','Clientes','Positivados','Pares','Vendas R$','Latitude','Longitude','Fora do território'];
  const rows=filtradas.map(m=>[m.uf,m.supervisor,m.rep,m.cidade,ROTULO[m.situacao],m.clientes,m.positivados,m.pares,m.valor,m.lat??'',m.lon??'',m.noTerritorio?'SIM':'NÃO']);
  const arquivo=[cab,...rows].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF'+arquivo],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='KIDY_MAPEAMENTO_COMERCIAL_2027.csv';link.click();URL.revokeObjectURL(url);
 }
 function mudarZoom(prox:number){setZoom(Math.min(8,Math.max(1,prox)));if(prox<=1)setDeslocamento({x:0,y:0})}
 return <div className="km-painel">
  <section className="km-filtros" aria-label="Filtros do mapeamento">
   <label>Estado<select value={uf} onChange={e=>{setUf(e.target.value);setSupervisor('');setRep('')}} style={inputStyle}><option value="">Todas as UFs</option>{ufOpcoes.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
   <label>Supervisor<select value={supervisor} onChange={e=>{setSupervisor(e.target.value);setRep('')}} style={inputStyle}><option value="">Todos</option>{supOpcoes.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
   <label>Representante<select value={rep} onChange={e=>setRep(e.target.value)} style={inputStyle}><option value="">Todos</option>{repOpcoes.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
   <label>Classificação<select value={situacao} onChange={e=>setSituacao(e.target.value)} style={inputStyle}><option value="">Todas as situações</option>{(Object.keys(ROTULO) as Situacao[]).map(v=><option key={v} value={v}>{ROTULO[v]}</option>)}</select></label>
   <label className="km-busca">Buscar município<input placeholder="Cidade, UF ou representante" value={busca} onChange={e=>setBusca(e.target.value)} style={inputStyle}/></label>
   <div className="km-acoes-filtros" style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><button className="km-btn km-limpar-filtros" type="button" onClick={()=>{setUf('');setSupervisor('');setRep('');setSituacao('');setBusca('');setSelecionada(null);setPagina(0);setZoom(1);setDeslocamento({x:0,y:0})}} disabled={!uf&&!supervisor&&!rep&&!situacao&&!busca&&!selecionada}>{"Limpar sele\u00e7\u00e3o"}</button><button className="km-btn km-exportar" type="button" disabled={!dados||carregando} onClick={exportar}>↓ Exportar CSV</button></div>
  </section>
  {carregando&&<KidyDataLoading key={JSON.stringify([uf,supervisor,rep,situacao,tentativa])} mensagem="Consultando municipios e indicadores autorizados..."/>}
  {erro&&<div className="km-erro" role="alert">{erro} <button type="button" className="km-btn" onClick={()=>setTentativa(v=>v+1)}>Tentar novamente</button></div>}
  {dados&&<>
   <div className="km-cards">
    <article className="km-card"><div className="km-card-label">Municípios / territórios</div><div className="km-card-num">{inteiro(totais.cidades)}</div><div className="km-card-nota">{inteiro(cidadesGeo)} com coordenadas</div></article>
    {(['COM_VENDAS','SEM_VENDAS','SEM_CLIENTES'] as Situacao[]).map(s=><article className="km-card" key={s}>
     <div className="km-card-label"><span className="km-ponto-leg" style={{background:COR[s]}}/>{ROTULO[s]}</div>
     <div className="km-card-num">{inteiro(totais[s])}</div>
     <div className="km-card-nota">{totais.cidades?decimal(totais[s]/totais.cidades*100):'0'}% do território exibido</div>
     <div className="km-card-bar"><span style={{width:`${totais.cidades?totais[s]/totais.cidades*100:0}%`,background:COR[s]}}/></div>
    </article>)}
    <article className="km-card"><div className="km-card-label">Clientes na carteira</div><div className="km-card-num">{inteiro(totais.clientes)}</div><div className="km-card-nota">{inteiro(totais.positivados)} positivados</div></article>
    <article className="km-card"><div className="km-card-label">Cobertura de clientes</div><div className="km-card-num">{decimal(taxa)}%</div><div className="km-card-nota">Clientes distintos atendidos</div><div className="km-card-bar"><span style={{width:`${Math.min(100,taxa)}%`,background:'#0f9d73'}}/></div></article>
   </div>
   {<ArtCartoesAnuais supervisor={supervisor} representante={rep} uf={uf} bloqueado={!!(situacao||busca.trim())}/>}
   <section className="km-mapa-card">
    <div className="km-mapa-topo">
     <div><div className="km-sobretitulo">INTELIGÊNCIA TERRITORIAL</div><h2>{nomeTerritorio}</h2><p>Distribuição geográfica das oportunidades comerciais • coleção Nov/26 a Abr/27</p></div>
     <div className="km-mapa-acoes"><button className="km-btn" type="button" onClick={()=>setExibirMapa(v=>!v)}>{exibirMapa?'Ocultar mapa':'Mostrar mapa'}</button><button className="km-btn" type="button" onClick={()=>{setZoom(v=>v+1);setSelecionada(null)}}>Centralizar</button></div>
    </div>
    {exibirMapa&&<div className="km-mapa-layout">
     <div className="km-mapa-wrap">
      <div className="km-mapa-faixa"><span className="km-ao-vivo"/> {inteiro(pontos.length)} pontos geográficos <span className="km-mapa-delim">• enquadramento automático</span></div>
      <MapaTerritorial linhas={filtradas} selecionada={selecionada} aoSelecionar={setSelecionada} centralizar={zoom} uf={uf}/>
      <div className="km-legenda">{(['COM_VENDAS','SEM_VENDAS','SEM_CLIENTES'] as Situacao[]).map(s=><button className="km-legenda-item" type="button" key={s} onClick={()=>setSituacao(situacao===s?'':s)} aria-pressed={situacao===s}><span className="km-ponto-leg" style={{background:COR[s]}}/>{ROTULO[s]}</button>)}</div>
     </div>
     <aside className="km-painel-lateral">
      {selecionado?<>
       <div className="km-lateral-topo"><div className="km-sobretitulo">MUNICÍPIO SELECIONADO</div><button className="km-fechar" onClick={()=>setSelecionada(null)} aria-label="Fechar município">×</button></div>
       <h3>{selecionado.cidade}<span> / {selecionado.uf}</span></h3>
       <span className="km-pill" style={{background:`${COR[selecionado.situacao]}22`,color:selecionado.situacao==='SEM_VENDAS'?'#8a5a00':COR[selecionado.situacao]}}>{ROTULO[selecionado.situacao]}</span>
       <div className="km-lateral-linhas"><div><span>Representante</span><strong>{opt(selecionado.rep)}</strong></div><div><span>Supervisor</span><strong>{opt(selecionado.supervisor)}</strong></div><div><span>Clientes</span><strong>{inteiro(selecionado.clientes)}</strong></div><div><span>Positivados</span><strong>{inteiro(selecionado.positivados)}</strong></div><div><span>Pares</span><strong>{inteiro(selecionado.pares)}</strong></div><div><span>Vendas</span><strong>{BRL.format(selecionado.valor)}</strong></div></div>
       {selecionado.noTerritorio&&<div className="km-observacao">Município fora do território atribuído no cadastro territorial.</div>}
      </>:<>
       <div className="km-sobretitulo">RESUMO DO TERRITÓRIO</div><h3>Visão comercial</h3>
       <p className="km-lateral-intro">Selecione um ponto do mapa para ver os indicadores do município.</p>
       <div className="km-cobertura"><div className="km-cobertura-circulo" style={{background:`conic-gradient(#0f9d73 ${Math.min(100,taxa)*3.6}deg,#e9eef1 0deg)`}}><div>{decimal(taxa)}<small>%</small></div></div><span>Cobertura de clientes</span></div>
       <div className="km-lateral-linhas"><div><span>Carteira</span><strong>{inteiro(totais.clientes)} clientes</strong></div><div><span>Positivados</span><strong>{inteiro(totais.positivados)}</strong></div><div><span>Pares</span><strong>{inteiro(totais.pares)}</strong></div><div><span>Vendas</span><strong>{BRL.format(totais.valor)}</strong></div></div>
       {ritmo&&<div className="km-ritmo"><span>Tempo para atender a carteira</span><strong>{totais.clientes===0?'Sem clientes':pendentesCarteira===0?'Carteira concluída':diasCarteira===null?'Sem ritmo de positivação':dias(diasCarteira)}</strong><small>{decimal(mediaCarteira)} clientes/dia no ritmo atual</small></div>}

      </>}
       <div className="km-preditiva" aria-label="Analise preditiva de cobertura">
        <div className="km-sobretitulo">INTELIGENCIA DE COBERTURA</div>
        <h4>{selecionado?`Meta de 80% • ${selecionado.cidade}`:'Meta de 80% da carteira'}</h4>
        <div className="km-proj-meta"><strong>{inteiro(previsao.meta)} clientes</strong><span>Faltam {inteiro(previsao.faltam)}</span></div>
        <div className="km-proj-historico"><strong>Ultimas quatro colecoes</strong>{previsao.historico.map((h,i)=><div key={i}><span>{h.rotulo}</span><strong>{decimal(h.percentual)}%</strong></div>)}</div>
        <div className="km-proj-indicador"><span>Chance simulada de atingir 80%</span><strong>{previsao.probabilidade===null?'Dados insuficientes':`${previsao.probabilidade}%`}</strong></div>
        <div className="km-proj-indicador"><span>Risco de capacidade insuficiente</span><strong>{previsao.risco===null?'Não estimado':`${previsao.risco}%`}</strong></div>
        <div className="km-proj-indicador"><span>Vendedores adicionais estimados</span><strong>{previsao.vendedoresAdicionais===null?'Não estimado':inteiro(previsao.vendedoresAdicionais)}</strong></div>
        {previsao.cenarios&&<p className="km-proj-cenarios">Projeção de clientes até abril: {inteiro(previsao.cenarios.conservador)} a {inteiro(previsao.cenarios.otimista)} (central: {inteiro(previsao.cenarios.central)}).</p>}
        <p className="km-proj-nota">{previsao.nota}</p>
       </div>
      {naoGeo>0&&<p className="km-alerta-geo">{inteiro(naoGeo)} registro(s) sem coordenadas não aparecem no mapa, mas permanecem na tabela.</p>}
     </aside>
    </div>}
   </section>
   <section className="km-tabela-card">
    <div className="km-tabela-head"><div><div className="km-sobretitulo">DETALHAMENTO</div><h2>Tabela de mapeamento</h2><p>{inteiro(lista.length)} registros no filtro atual</p></div><div className="km-abas"><button type="button" className={aba==='municipios'?'ativo':''} onClick={()=>setAba('municipios')}>Por município</button><button type="button" className={aba==='resumo'?'ativo':''} onClick={()=>setAba('resumo')}>Por UF e representante</button></div></div>
    <div className="km-table-scroll"><table><thead><tr>{(aba==='municipios'?['Município','UF','Rep','Situação','Clientes','Positivados','Pares','Vendas']:['UF','Rep','Municípios','Com vendas','Sem vendas','Sem clientes','Clientes','Positivados','Dias p/ carteira']).map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>
     {aba==='municipios'?(lista as MunicipioMapeado[]).slice(paginaAtual*40,(paginaAtual+1)*40).map(m=><tr key={keyCidade(m)} className={selecionada===keyCidade(m)?'selecionada':''} onClick={()=>{setSelecionada(keyCidade(m));setExibirMapa(true)}} title="Selecionar município no mapa"><td className="km-cidade">{m.cidade}</td><td>{m.uf}</td><td>{opt(m.rep)}</td><td><span className="km-status"><span className="km-ponto-leg" style={{background:COR[m.situacao]}}/>{ROTULO[m.situacao]}</span></td><td>{inteiro(m.clientes)}</td><td>{inteiro(m.positivados)}</td><td>{inteiro(m.pares)}</td><td>{BRL.format(m.valor)}</td></tr>):(lista as typeof listaUF).slice(paginaAtual*40,(paginaAtual+1)*40).map(x=><tr key={x.uf+'|'+x.rep}><td className="km-cidade">{x.uf}</td><td>{opt(x.rep)}</td><td>{inteiro(x.cidades)}</td><td>{inteiro(x.comVendas)}</td><td>{inteiro(x.semVendas)}</td><td>{inteiro(x.semClientes)}</td><td>{inteiro(x.clientes)}</td><td>{inteiro(x.positivados)}</td><td>{dias(x.diasNecessarios)}</td></tr>)}
     {lista.length===0&&<tr><td colSpan={9} className="km-vazio">Nenhum registro encontrado para os filtros selecionados.</td></tr>}
    </tbody></table></div>
    <footer className="km-rodape"><span>Página {paginaAtual+1} de {paginas} • {inteiro(lista.length)} registros</span><div><button className="km-btn" type="button" disabled={paginaAtual===0} onClick={()=>setPagina(x=>Math.max(0,x-1))}>Anterior</button><button className="km-btn" type="button" disabled={paginaAtual+1>=paginas} onClick={()=>setPagina(x=>x+1)}>Próxima</button></div></footer>
   </section>
   <div className="km-nota">Coleção de novembro/2026 a abril/2027 • Calendário comercial: {dados.diasTotais} dias (novembro 16; dezembro 12; janeiro a abril conforme dias uteis). Dados da base: {dados.referencia}. Atualização: {new Date(dados.geradoEm).toLocaleString('pt-BR')}. Os dias por UF são estimados pelo ritmo dos clientes daquela UF; quando não há positivação, aparece “Sem ritmo”.</div>
  </>}
 </div>;
}