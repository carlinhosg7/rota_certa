export type ColecaoHistorica = { id:string; rotulo:string; inicio:string; fim:string; diasUteis:number; positivados:number };
export type MunicipioMapeado = {
  uf:string; cidade:string; cityKey:string; rep:string; supervisor:string;
  lat:number|null; lon:number|null; populacao:number; noTerritorio:boolean;
  clientes:number; positivados:number; pares:number; valor:number;
  historico?:ColecaoHistorica[];
  situacao:'COM_VENDAS'|'SEM_VENDAS'|'SEM_CLIENTES';
};
export type ResumoMapeamento = {
  rep:string; supervisor:string; clientes:number; positivados:number;
  cobertura:number; diasDisponiveis:number; diasDecorridos:number;
  mediaDia:number; diasNecessarios:number|null; diasRestantes:number|null;
  historico?:ColecaoHistorica[];
};
export type BaseMapeamento = {
  geradoEm:string; referencia:string; colecao:string; diasTotais:number;
  linhas:MunicipioMapeado[]; resumo:ResumoMapeamento[];
  divergencias:{semGeo:string[];foraTerritorio:number;semRep:number};
};
