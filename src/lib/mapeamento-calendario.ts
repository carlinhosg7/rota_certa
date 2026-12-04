export const INICIO_COLECAO = '2026-11-09';
export const FIM_COLECAO = '2027-04-30';
export const FERIADOS_NACIONAIS = new Set([
  '2026-11-02','2026-11-15','2026-11-20','2026-12-25',
  '2027-01-01','2027-02-08','2027-02-09','2027-03-26','2027-04-21',
]);
export const MESES = [
  { mes:'2026-11', rotulo:'Nov/26', dias:16 },
  { mes:'2026-12', rotulo:'Dez/26', dias:12 },
  { mes:'2027-01', rotulo:'Jan/27', dias:20 },
  { mes:'2027-02', rotulo:'Fev/27', dias:18 },
  { mes:'2027-03', rotulo:'Mar/27', dias:22 },
  { mes:'2027-04', rotulo:'Abr/27', dias:21 },
] as const;
export const DIAS_TOTAL = MESES.reduce((total,m)=>total+(m.mes<="2026-12"?m.dias:contarUteis(m.mes)),0);
function diaUtil(data: string) {
  const w = new Date(`${data}T12:00:00Z`).getUTCDay();
  return w !== 0 && w !== 6 && !FERIADOS_NACIONAIS.has(data);
}
function contarUteis(mes: string, ate: string = FIM_COLECAO): number {
  const [a,m]=mes.split('-').map(Number);
  const ultimo=new Date(Date.UTC(a,m,0)).getUTCDate();
  let n=0;
  for(let d=1;d<=ultimo;d++) {
    const data=`${mes}-${String(d).padStart(2,'0')}`;
    if(data>=INICIO_COLECAO && data<=ate && data<=FIM_COLECAO && diaUtil(data)) n++;
  }
  return n;
}
export function diasDecorridos(ate: string): number {
  if (ate < INICIO_COLECAO) return 0;
  let n=0;
  for (const m of MESES) {
    if (ate < m.mes+'-01') break;
    const [ano,mes]=m.mes.split('-').map(Number);
    const ultimo = new Date(Date.UTC(ano,mes,0)).getUTCDate();
    let uteis=0;
    for(let d=1;d<=ultimo;d++) {
      const data=`${m.mes}-${String(d).padStart(2,'0')}`;
      if(data>=INICIO_COLECAO && data<=ate && data<=FIM_COLECAO && diaUtil(data)) uteis++;
    }
    n+=m.mes<="2026-12"?Math.min(m.dias,uteis):uteis;
  }
  return Math.min(DIAS_TOTAL,n);
}
export function dataSP() {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
export function diasParaCarteira(clientes:number,positivados:number,dias:number):number|null {
  return clientes>0 && positivados>=clientes ? 0 : positivados>0 && dias>0 ? (positivados/dias)*Math.max(0,clientes-positivados) : null;
}
