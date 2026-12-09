import "server-only";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { carregarMapaRepresentantes, normalizarRepresentante } from "./representantes-oficiais";
import { aplicarClassificacaoV5, codigoV5, corte24V5, type CadastroAtual, type Identidade, type ResultadoCarteira } from "./carteira-02-grupos-regra";
const NOME="KIDY_CARTEIRA02_INDICE_V5_PRIVADO.json";
const MAX_IDADE=36*3600000;
function hojeSP(){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());return ["year","month","day"].map(k=>p.find(x=>x.type===k)?.value).join("-");}
type Fontes={identidades:Identidade[];cadastro:CadastroAtual;ultimas:Map<string,string>;invalidos:Set<string>};
type Dados={identidades:Identidade[];cadastro:{todos:string[];ativos:[string,string[]][]};ultimas:[string,string][];invalidos:string[];menor:string;maior:string;total:number};
let cache:{expira:number;gerado:number;dados:Fontes}|undefined;
let pendente:Promise<Fontes>|undefined;
async function carregarIndice(hoje:string):Promise<Fontes>{
 if(cache&&cache.expira>Date.now()&&Date.now()-cache.gerado<=MAX_IDADE)return cache.dados;
 if(!pendente)pendente=(async()=>{
  const inicio=Date.now();let bytes:Buffer;
  const local=process.env.KIDY_CARTEIRA02_INDEX_REMOTE==="1"?"":(process.env.KIDY_CARTEIRA02_INDEX_FILE||"");
  if(local)bytes=await fs.readFile(/* turbopackIgnore: true */ local);
  else{
   const drive=require("./google-drive-data.cjs");
   const resposta=await drive.chamarAPI("listar");
   const achados=Array.isArray(resposta.arquivos)?resposta.arquivos.filter((a:{nome?:string;caminho?:string})=>a.nome===NOME&&a.caminho===NOME):[];
   if(achados.length!==1)throw Error("Carteira 02: indice privado ausente ou ambiguo no Drive");
   bytes=await drive.baixarArquivo(achados[0]);
  }
  const x=JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/,""));
  const gerado=Date.parse(x.geradoEm);
  if(x.schema!==1||!Number.isFinite(gerado)||gerado>Date.now()+60000||Date.now()-gerado>MAX_IDADE||typeof x.payload!=="string"||typeof x.sha256!=="string"||x.referencia>hoje)throw Error("Carteira 02: indice invalido ou desatualizado; executar gerador");
  const payload=Buffer.from(x.payload,"base64");
  if(createHash("sha256").update(payload).digest("hex")!==x.sha256)throw Error("Carteira 02: integridade do indice invalida");
  const d=JSON.parse(gunzipSync(payload,{maxOutputLength:30*1024*1024}).toString("utf8")) as Dados;
  const limite=new Date(`${hoje}T00:00:00Z`);limite.setUTCDate(limite.getUTCDate()-7);
  if(!Array.isArray(d.identidades)||!d.identidades.length||!Array.isArray(d.cadastro?.todos)||d.cadastro.todos.length<10000||!Array.isArray(d.cadastro.ativos)||!Array.isArray(d.ultimas)||!d.ultimas.length||!Array.isArray(d.invalidos)||d.total<1000000||d.menor>corte24V5(hoje)||d.maior<limite.toISOString().slice(0,10))throw Error("Carteira 02: indice incompleto ou faturamento desatualizado");
  const dados:Fontes={identidades:d.identidades,cadastro:{todos:new Set(d.cadastro.todos),ativos:new Map(d.cadastro.ativos.map(([id,reps])=>[id,new Set(reps)]))},ultimas:new Map(d.ultimas),invalidos:new Set(d.invalidos)};
  if(!dados.cadastro.ativos.size||dados.ultimas.size!==d.ultimas.length)throw Error("Carteira 02: indice inconsistente");
  cache={expira:Date.now()+5*60000,gerado,dados};console.info(`[CARTEIRA02 INDICE] ${d.total} vendas consolidadas; leitura ${Date.now()-inicio}ms`);return dados;
 })().finally(()=>{pendente=undefined;});
 return pendente;
}
export async function aplicarRegraReativacaoGrupos(base:ResultadoCarteira):Promise<ResultadoCarteira>{
 const hoje=hojeSP();const [f,mapa]=await Promise.all([carregarIndice(hoje),carregarMapaRepresentantes()]);
 return aplicarClassificacaoV5(base,f.identidades,f.cadastro,f.ultimas,f.invalidos,hoje,v=>normalizarRepresentante(codigoV5(v),mapa).codigo,r=>Boolean(mapa.cadastro.get(r)?.ativo));
}