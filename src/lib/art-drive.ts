import 'server-only';
import { createHash } from 'node:crypto';
const drive = require('./google-drive-data.cjs');
const NAMES = ['ART_PEDIDOS.parquet','ART_MAPEAMENTO.parquet','ART_CONTROLE.json'] as const;
type Name=typeof NAMES[number];
type Meta={id:string;nome:string;tamanho:number;atualizadoEm:string};
export type ArtControl={versao:string;criado:string;status:string;linhas:number;linhas_mapeamento:number;totais:Record<string,number>;integridade?:Record<string,{bytes:number;sha256:string}>};
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const chunk=1024*1024;
async function catalog():Promise<Map<string,Meta>>{
 const d=await drive.chamarAPI('art_listar');
 if(!Array.isArray(d.arquivos))throw Error('Catalogo ART invalido');
 const map=new Map<string,Meta>();
 for(const m of d.arquivos){if(!NAMES.includes(m.nome)||map.has(m.nome)||typeof m.id!=='string'||typeof m.atualizadoEm!=='string'||!Number.isSafeInteger(m.tamanho)||m.tamanho<1)throw Error('Metadado ART invalido');map.set(m.nome,m);}
 if(map.size!==NAMES.length)throw Error('Versao ART incompleta');return map;
}
async function download(m:Meta):Promise<Buffer>{
 if(m.tamanho>256*1024*1024)throw Error('Arquivo ART excede limite');
 const count=Math.ceil(m.tamanho/chunk);const result=Buffer.alloc(m.tamanho);let next=0;let failed=false;
 async function worker(){try{while(!failed){const i=next++;if(i>=count)return;const p=await drive.chamarAPI('art_arquivo',{id:m.id,parte:i,atualizadoEm:m.atualizadoEm,tamanhoTotal:m.tamanho});
 if(p.id!==m.id||p.nome!==m.nome||p.parte!==i||p.totalPartes!==count||p.tamanhoTotal!==m.tamanho||p.atualizadoEm!==m.atualizadoEm||typeof p.base64!=='string')throw Error('Parte ART divergente');
 const b=Buffer.from(p.base64,'base64');if(b.length!==Math.min(chunk,m.tamanho-i*chunk))throw Error('Tamanho ART divergente');b.copy(result,i*chunk);
 }}catch(e){failed=true;throw e;}}
 const settled=await Promise.allSettled(Array.from({length:Math.min(4,count)},worker));const error=settled.find(x=>x.status==='rejected');if(error?.status==='rejected')throw error.reason;
 return result;
}
type Snapshot={control:ArtControl;files:Map<string,Meta>;key:string};
let recent:{at:number;s:Snapshot}|undefined;let pending:Promise<Snapshot>|undefined;
export async function artSnapshot():Promise<Snapshot>{
 if(recent&&Date.now()-recent.at<60000)return recent.s;
 if(pending)return pending;
 pending=(async()=>{const files=await catalog();const m=files.get('ART_CONTROLE.json')!;if(m.tamanho>65536)throw Error('Controle ART muito grande');
 const bytes=await download(m);const control=JSON.parse(bytes.toString('utf8')) as ArtControl;
 if(!/^ART_\d{8}_\d{6}_\d{6}$/.test(control.versao)||control.status!=='VALIDADO_TECNICAMENTE_LOCAL'||!control.integridade)throw Error('Controle remoto ART invalido');
 for(const n of NAMES.slice(0,2)){const h=control.integridade[n];if(!h||h.bytes!==files.get(n)!.tamanho||!/^[a-f0-9]{64}$/.test(h.sha256))throw Error('Manifesto ART incompleto');}
 const s={control,files,key:digest(bytes)};recent={at:Date.now(),s};return s;})();
 try{return await pending;}finally{pending=undefined;}
}
const buffers=new Map<string,Buffer>();const downloads=new Map<string,Promise<Buffer>>();
export async function artBuffer(s:Snapshot,n:Name):Promise<Buffer>{
 const h=s.control.integridade?.[n];if(!h)throw Error('Hash ART ausente');const key=n+':'+h.sha256;
 const cached=buffers.get(key);if(cached)return cached;const running=downloads.get(key);if(running)return running;
 const job=(async()=>{const b=await download(s.files.get(n)!);if(b.length!==h.bytes||digest(b)!==h.sha256||b.subarray(0,4).toString()!=='PAR1'||b.subarray(-4).toString()!=='PAR1')throw Error('Integridade ART divergente');
 for(const k of buffers.keys())if(k.startsWith(n+':'))buffers.delete(k);buffers.set(key,b);return b;})();downloads.set(key,job);try{return await job;}finally{downloads.delete(key);}
}
