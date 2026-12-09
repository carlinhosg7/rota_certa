import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';
const dir=path.dirname(fileURLToPath(import.meta.url));
const base=process.argv[2];
if(!base) throw Error('Informe a pasta de bases');
const destino=path.join(base,'KIDY_CARTEIRA02_INDICE_V5_PRIVADO.json');
const uid=randomUUID();
const regra=path.join(dir,`.carteira-regra-${uid}.mjs`);
const fonte=path.join(dir,`.carteira-fonte-${uid}.mjs`);
const tmp=path.join(base,`.carteira02-${uid}.tmp`);
const trans=(s)=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
function compile(s){const r=trans(s);const errors=(r.diagnostics??[]).filter(x=>x.category===ts.DiagnosticCategory.Error);if(errors.length)throw Error(errors.map(x=>ts.flattenDiagnosticMessageText(x.messageText,' ')).join('; '));return r.outputText;}
try{
 await fs.writeFile(regra,compile(await fs.readFile(path.join(dir,'../src/lib/carteira-02-grupos-regra.ts'),'utf8')));
 const codigo=(await fs.readFile(path.join(dir,'carteira02-indice-fontes.ts.txt'),'utf8')).replace('../src/lib/carteira-02-grupos-regra','./'+path.basename(regra));
 await fs.writeFile(fonte,compile(codigo));
 const {gerar,NOMES,hojeSP}=await import(pathToFileURL(fonte).href);
 const hoje=hojeSP();
 const versao=async()=>Promise.all(NOMES.map(async n=>{const s=await fs.stat(path.join(base,n));if(!s.isFile()||s.size<=0)throw Error('Fonte invalida: '+n);return [n,s.size,s.mtimeMs];}));
 const antes=await versao();
 let anterior;try{anterior=JSON.parse(await fs.readFile(destino,'utf8'));}catch{}
 if(!process.argv.includes('--force')&&anterior?.schema===1&&anterior.referencia===hoje&&JSON.stringify(anterior.fontes)===JSON.stringify(antes)&&typeof anterior.payload==='string'&&createHash('sha256').update(Buffer.from(anterior.payload,'base64')).digest('hex')===anterior.sha256){console.log('INDICE ATUAL - SEM REPROCESSAR');process.exitCode=0;}
 else{
  if(!process.argv.includes('--force')&&antes.some(x=>Date.now()-x[2]<120000))throw Error('Fonte alterada nos ultimos 2 minutos; aguardar estabilizacao');
  const dados=await gerar(hoje);
  if(JSON.stringify(antes)!==JSON.stringify(await versao()))throw Error('Fontes mudaram durante processamento; indice anterior preservado');
  if(dados.total<1000000||dados.cadastro.todos.length<10000||!dados.identidades.length||!dados.ultimas.length)throw Error('Indice incompleto');
  const payload=gzipSync(Buffer.from(JSON.stringify(dados),'utf8'));
  const saida={schema:1,referencia:hoje,geradoEm:new Date().toISOString(),fontes:antes,sha256:createHash('sha256').update(payload).digest('hex'),payload:payload.toString('base64')};
  await fs.writeFile(tmp,JSON.stringify(saida),'utf8');await fs.rename(tmp,destino);
  console.log(`INDICE GERADO: ${destino} | ${dados.total} vendas | ${dados.ultimas.length} clientes | ${payload.length} bytes comprimidos | ${hoje}`);
 }
}finally{await Promise.all([regra,fonte,tmp].map(f=>fs.rm(f,{force:true}).catch(()=>{})));}