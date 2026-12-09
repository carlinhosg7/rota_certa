// Regra comum a todos os consumidores da Carteira 02. Sem acesso a IO.
import type { ClienteCarteira } from "./carteira-2027-data";

export const MARCADOR_V5 = "CARTEIRA02_V5_ORIGEM_REATIVACAO";
export const MOTIVOS_V5 = [
  "GRUPO_COM_FATURAMENTO_RECENTE", "REVISAR_IDENTIFICACAO_GRUPO_CNPJ",
  "AUSENTE_CARTEIRA_ATUAL", "INATIVO_CARTEIRA_ATUAL", "REP_DIVERGENTE_OU_SEM_REP_ATIVO",
] as const;
export type MotivoV5 = typeof MOTIVOS_V5[number];
export type Identidade = { codigoCliente: unknown; codigoGrupoCliente: unknown; cnpj: unknown };
export type CadastroAtual = { todos: Set<string>; ativos: Map<string, Set<string>> };
export type ResultadoCarteira = { clientes: ClienteCarteira[]; resumo: Record<string, unknown> };
export const codigoV5 = (v: unknown) => String(v ?? "").trim().replace(/\.0+$/, "");
export const codigoValidoV5 = (v: unknown) => {
  const s = codigoV5(v);
  return /^\d+$/.test(s) && /[1-9]/.test(s) ? s : "";
};
export function chaveGrupoCarteira(c: { codigoGrupoCliente?: unknown; codigoCliente?: unknown }) {
  const g = codigoValidoV5(c.codigoGrupoCliente);
  return g ? `GRUPO:${g}` : `CLIENTE:${codigoV5(c.codigoCliente)}`;
}
export function nomeGrupoCarteira(c: { codigoGrupoCliente?: unknown; codigoCliente?: unknown; grupoCliente?: string; razaoSocial?: string }) {
  const nome = String(c.grupoCliente ?? "").trim();
  const normal = nome.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return codigoValidoV5(c.codigoGrupoCliente) && !["", "NAOINFORMADO", "SEMGRUPO", "NA", "NAN", "NULL", "NONE"].includes(normal)
    ? nome : String(c.razaoSocial ?? "").trim() || codigoV5(c.codigoCliente);
}
export function raizCnpjV5(v: unknown): string {
  let s = codigoV5(v);
  if (/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(s)) {
    if (s.split(/[eE]/)[0].replace(/\D/g, "").length < 13) return "";
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < 0) return "";
    s = String(n);
  } else if (/^[0-9./\-\s]+$/.test(s)) s = s.replace(/\D/g, "");
  else return "";
  if (s.length !== 13 && s.length !== 14) return "";
  s = s.padStart(14, "0");
  if (new Set(s).size === 1) return "";
  const pesos = [[5,4,3,2,9,8,7,6,5,4,3,2], [6,5,4,3,2,9,8,7,6,5,4,3,2]];
  for (const p of pesos) {
    const resto = p.reduce((a,w,i) => a + Number(s[i])*w, 0) % 11;
    if (Number(s[p.length]) !== (resto < 2 ? 0 : 11-resto)) return "";
  }
  return s.slice(0,8);
}
export function corte24V5(hoje: string): string {
  const [ano,mes,dia] = hoje.split("-").map(Number);
  const d = new Date(Date.UTC(ano-2,mes-1,1));
  d.setUTCDate(Math.min(dia,new Date(Date.UTC(ano-2,mes,0)).getUTCDate()));
  return d.toISOString().slice(0,10);
}
export function dataVendaV5(v: unknown): string | null {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString().slice(0,10) : null;
  if (typeof v !== "string") return null;
  const s=v.trim();
  let m=s.match(/^(\d{4})[/-](\d{2})[/-](\d{2})/);
  let ano:number, mes:number, dia:number;
  if (m) [ano,mes,dia]=m.slice(1).map(Number);
  else {
    m=s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
    if (m) [dia,mes,ano]=m.slice(1).map(Number);
    else {
      m=s.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (!m) return null;
      [ano,mes,dia]=m.slice(1).map(Number);
    }
  }
  const d=new Date(Date.UTC(ano,mes-1,dia));
  return d.getUTCFullYear()===ano && d.getUTCMonth()===mes-1 && d.getUTCDate()===dia ? d.toISOString().slice(0,10):null;
}
export function numeroVendaV5(v: unknown): number | null {
  if (v==null || (typeof v === "string" && !v.trim())) return null;
  let s=String(v).trim().replace(/R\$|\s/g, "");
  if (s.includes(",")) s=s.replace(/\./g,"").replace(",",".");
  const n=Number(s);
  return Number.isFinite(n)?n:null;
}
export function origemReativacaoV5(c: ClienteCarteira) {
  return c.situacao === "REATIVACAO" || (c.flags ?? []).includes(MARCADOR_V5);
}
export function motivoV5(c: ClienteCarteira): string {
  return MOTIVOS_V5.find(m => (c.flags ?? []).includes(m)) ?? (c.situacao === "REATIVACAO" ? "CONFIRMADO" : "");
}
export function construirComponentesV5(identidades: Identidade[]) {
  const pai = new Map<string,string>();
  const identificados = new Set<string>();
  function find(x:string):string {
    if (!pai.has(x)) pai.set(x,x);
    let a=x;
    while(pai.get(a)!==a) a=pai.get(a)!;
    while(pai.get(x)!==x) { const b=pai.get(x)!; pai.set(x,a); x=b; }
    return a;
  }
  function union(a:string,b:string) { a=find(a); b=find(b); if(a!==b) pai.set(b,a); }
  for(const c of identidades) {
    const id=codigoValidoV5(c.codigoCliente);
    if(!id) continue;
    const k=`C:${id}`; find(k);
    const g=codigoValidoV5(c.codigoGrupoCliente), r=raizCnpjV5(c.cnpj);
    if(g) { union(k,`G:${g}`); identificados.add(id); }
    if(r) { union(k,`R:${r}`); identificados.add(id); }
  }
  const componente = new Map<string,string>();
  for(const k of pai.keys()) if(k.startsWith("C:")) componente.set(k.slice(2),find(k));
  return { componente, identificados };
}
export function aplicarClassificacaoV5(
  base: ResultadoCarteira, identidades: Identidade[], cadastro: CadastroAtual,
  ultimas: Map<string,string>, registrosInvalidos: Set<string>, hoje: string,
  normalizarRep: (v: unknown) => string, repAtivo: (v: string) => boolean,
): ResultadoCarteira {
  const corte=corte24V5(hoje);
  const {componente,identificados}=construirComponentesV5([...base.clientes,...identidades]);
  const candidatos=base.clientes.filter(c=>origemReativacaoV5(c) && String(c.situacaoEmpresa??"").trim().toUpperCase()!=="BAIXADA");
  const alvo=new Set(candidatos.map(c=>componente.get(codigoV5(c.codigoCliente))));
  if(alvo.has(undefined)) throw new Error("Carteira 02: codigo candidato invalido");
  for(const id of registrosInvalidos) if(alvo.has(componente.get(id))) throw new Error("Carteira 02: faturamento invalido em cliente de grupo investigado");
  const ultimaGrupo=new Map<string,string>();
  for(const [id,d] of ultimas) {
    const k=componente.get(id);
    if(k && alvo.has(k) && d>=corte && d<=hoje && (!ultimaGrupo.has(k)||d>ultimaGrupo.get(k)!)) ultimaGrupo.set(k,d);
  }
  const contagens: Record<string,number>={};
  const clientes=base.clientes.map(c=>{
    if(!origemReativacaoV5(c)||String(c.situacaoEmpresa??"").trim().toUpperCase()==="BAIXADA") return c;
    const id=codigoV5(c.codigoCliente), k=componente.get(id)!;
    const reps=new Set((c.representanteAtual??[]).map(r=>normalizarRep(r.codigo)).filter(repAtivo));
    const confirmados=[...reps].filter(r=>cadastro.ativos.get(id)?.has(r));
    let motivo:MotivoV5|undefined;
    if(ultimaGrupo.has(k)) motivo="GRUPO_COM_FATURAMENTO_RECENTE";
    else if(!identificados.has(id)) motivo="REVISAR_IDENTIFICACAO_GRUPO_CNPJ";
    else if(!confirmados.length) motivo=!cadastro.todos.has(id)?"AUSENTE_CARTEIRA_ATUAL":!cadastro.ativos.has(id)?"INATIVO_CARTEIRA_ATUAL":"REP_DIVERGENTE_OU_SEM_REP_ATIVO";
    contagens[motivo??"CONFIRMADO"]=(contagens[motivo??"CONFIRMADO"]??0)+1;
    const flags=(c.flags??[]).filter(f=>f!==MARCADOR_V5 && !(MOTIVOS_V5 as readonly string[]).includes(f));
    if(motivo) return {...c, carteira:"PENDENTE_QUALIFICACAO", situacao:"PENDENTE_QUALIFICACAO", faixa:motivo, flags:[...flags,MARCADOR_V5,motivo]};
    // Recalcular apenas a classificacao da Carteira 02; preservar datas, financeiro e ficha.
    const meses=c.mesesSemCompra;
    const faixa=meses==null?"SEM_HISTORICO_VALIDADO":meses<=36?"25_A_36_MESES":meses<=60?"37_A_60_MESES":"ACIMA_60_MESES";
    const restaurada=(c.flags??[]).includes(MARCADOR_V5);
    const vinculos=confirmados.map(r=>({codigo:r,nome:c.representanteAtual.find(v=>normalizarRep(v.codigo)===r)?.nome||r}));
    return {...c,carteira:"02_REATIVACAO",situacao:"REATIVACAO",faixa:restaurada?faixa:c.faixa,flags,representantes:vinculos,representanteAtual:vinculos};
  });
  const qtd=(f:(c:ClienteCarteira)=>boolean)=>clientes.filter(f).length;
  return {clientes,resumo:{...base.resumo, referenciaRegraGruposV5:hoje, corte24MesesRegraGruposV5:corte,
    reativacaoRegraGruposV5:contagens, totalClientes:clientes.length,
    ativa:qtd(c=>c.situacao==="ATIVA"),reativacao:qtd(c=>c.situacao==="REATIVACAO"),pendenteQualificacao:qtd(c=>c.situacao==="PENDENTE_QUALIFICACAO"),
    faixas:{meses25a36:qtd(c=>c.faixa==="25_A_36_MESES"),meses37a60:qtd(c=>c.faixa==="37_A_60_MESES"),acima60:qtd(c=>c.faixa==="ACIMA_60_MESES")}}};
}
