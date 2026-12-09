import "server-only";
import * as XLSX from "xlsx";
import { parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { atualizarCatalogoDrive, lerArquivoComercial } from "./google-drive-adapter";
import { carregarMapaRepresentantes, normalizarRepresentante } from "./representantes-oficiais";
import { aplicarClassificacaoV5, codigoV5, dataVendaV5, numeroVendaV5, corte24V5, type CadastroAtual, type Identidade, type ResultadoCarteira } from "./carteira-02-grupos-regra";

const PRE="DADOS PREDITIVA CLIENTES.xlsx", COMPLEMENTO="base clientes.xlsx", ATUAL="CARTEIRA CLIENTES ATUAL.xlsx";
const FAT=Array.from({length:6},(_,i)=>`DADOS_PREDITIVA_FAT_${i+1}.parquet`);
const NOMES=[PRE,COMPLEMENTO,ATUAL,...FAT];
const norm=(v:unknown)=>String(v??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]/g,"");
function hojeSP(){ const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());return ["year","month","day"].map(k=>p.find(x=>x.type===k)?.value).join("-"); }
async function linhas(nome:string){const wb=XLSX.read(await lerArquivoComercial(nome),{type:"buffer"});const ws=wb.Sheets[wb.SheetNames[0]];if(!ws) throw new Error(`Carteira 02: aba ausente em ${nome}`);return XLSX.utils.sheet_to_json<unknown[]>(ws,{header:1,defval:"",raw:true});}
function colunas(rows:unknown[][],required:string[],nome:string){ const idx=rows.slice(0,50).findIndex(r=>required.every(k=>r.map(norm).includes(k)));if(idx<0) throw new Error(`Carteira 02: cabecalho invalido em ${nome}`);return {dados:rows.slice(idx+1),campos:rows[idx].map(norm)}; }
async function identidades():Promise<Identidade[]>{const out:Identidade[]=[];for(const nome of [PRE,COMPLEMENTO]){const {dados,campos}=colunas(await linhas(nome),["CODIGOCLIENTE"],nome);const id=campos.indexOf("CODIGOCLIENTE");const grupo=["CODIGOGRUPOCLIENTE","CODGRUPOCLIENTE","CODIGOGRUPO"].map(x=>campos.indexOf(x)).find(i=>i>=0)??-1;const cnpj=["CNPJ","CNPJCPF","CPFCNPJ","CGCCPF","CGC","NUMEROCNPJ","CNPJCLIENTE"].map(x=>campos.indexOf(x)).find(i=>i>=0)??-1;if(nome===PRE&&(grupo<0||cnpj<0)) throw new Error("Carteira 02: cadastro integral sem grupo ou CNPJ");if(grupo<0&&cnpj<0)continue;for(const r of dados)out.push({codigoCliente:r[id],codigoGrupoCliente:grupo>=0?r[grupo]:undefined,cnpj:cnpj>=0?r[cnpj]:undefined});}return out;}
async function cadastroAtual():Promise<CadastroAtual>{const {dados,campos}=colunas(await linhas(ATUAL),["CODIGO","RAZAOSOCIAL","CODIGOREPRESENTANTE","SITUACAO"],ATUAL);const id=campos.indexOf("CODIGO"),rep=campos.indexOf("CODIGOREPRESENTANTE"),st=campos.indexOf("SITUACAO");const todos=new Set<string>(),ativos=new Map<string,Set<string>>();for(const r of dados){const c=codigoV5(r[id]),p=codigoV5(r[rep]);if(!/^\d+$/.test(c))continue;todos.add(c);if(norm(r[st])!=="ATIVO")continue;if(!/^\d+$/.test(p))throw new Error("Carteira 02: representante invalido no cadastro atual");if(!ativos.has(c))ativos.set(c,new Set());ativos.get(c)!.add(p);}if(!ativos.size)throw new Error("Carteira 02: cadastro atual sem clientes ativos");return {todos,ativos};}
type Fontes={identidades:Identidade[];cadastro:CadastroAtual;ultimas:Map<string,string>;invalidos:Set<string>};
let cache:{chave:string;fontes:Fontes}|undefined;
let pendente:{chave:string;promise:Promise<Fontes>}|undefined;
async function fontes(hoje:string):Promise<Fontes>{
  const catalogo=await atualizarCatalogoDrive();
  const arquivos=NOMES.map(nome=>{const f=catalogo.filter(a=>a.nome===nome);if(f.length!==1)throw new Error(`Carteira 02: fonte ausente ou ambigua: ${nome}`);return f[0];});
  const chave=JSON.stringify([hoje,...arquivos.map(f=>[f.id,f.tamanho,f.atualizadoEm])]);
  if(cache?.chave===chave)return cache.fontes;
  if(pendente?.chave===chave)return pendente.promise;
  const promise=(async()=>{
    const ids=await identidades(); const cadastro=await cadastroAtual();
    const ultimas=new Map<string,string>(),invalidos=new Set<string>();let menor="",maior="",total=0;
    for(const nome of FAT){
      const bytes=await lerArquivoComercial(nome);
      const file={byteLength:bytes.byteLength,slice:(start:number,end?:number)=>Uint8Array.from(bytes.subarray(start,end)).buffer};
      const cols=["Codigo Cliente","Data Emissao","Qtd Faturada","Vlr Faturado"];
      const rows=await parquetReadObjects({file,columns:cols,compressors});
      if(!rows.length)throw new Error(`Carteira 02: faturamento vazio ${nome}`);
      total+=rows.length;
      for(const r of rows){
        const id=codigoV5(r[cols[0]]),raw=r[cols[1]];
        if(raw==null){if(id)invalidos.add(id);continue;}
        const dia=dataVendaV5(raw);if(!dia)throw new Error(`Carteira 02: data invalida em ${nome}`);
        if(!menor||dia<menor)menor=dia;if(!maior||dia>maior)maior=dia;
        if(!id||dia>hoje)continue;
        const q=numeroVendaV5(r[cols[2]]),v=numeroVendaV5(r[cols[3]]);
        if(q==null||v==null){invalidos.add(id);continue;}
        if((q>0||v>0)&&(!ultimas.has(id)||dia>ultimas.get(id)!))ultimas.set(id,dia);
      }
      console.info(`[CARTEIRA02 V5] ${nome}: ${rows.length} registros`);
    }
    const limite=new Date(`${hoje}T00:00:00Z`);limite.setUTCDate(limite.getUTCDate()-7);
    if(!menor||menor>corte24V5(hoje)||maior<limite.toISOString().slice(0,10))throw new Error("Carteira 02: cobertura historica insuficiente ou faturamento desatualizado");
    console.info(`[CARTEIRA02 V5] faturamento=${total} periodo=${menor}/${maior}`);
    const resultado={identidades:ids,cadastro,ultimas,invalidos};cache={chave,fontes:resultado};return resultado;
  })();
  pendente={chave,promise};
  try{return await promise;}finally{if(pendente?.promise===promise)pendente=undefined;}
}
export async function aplicarRegraReativacaoGrupos(base:ResultadoCarteira):Promise<ResultadoCarteira>{
  const hoje=hojeSP();const [f,mapa]=await Promise.all([fontes(hoje),carregarMapaRepresentantes()]);
  const resultado=aplicarClassificacaoV5(base,f.identidades,f.cadastro,f.ultimas,f.invalidos,hoje,v=>normalizarRepresentante(codigoV5(v),mapa).codigo,r=>Boolean(mapa.cadastro.get(r)?.ativo));
  console.info("[CARTEIRA02 V5] classificacao",resultado.resumo.reativacaoRegraGruposV5);
  return resultado;
}
