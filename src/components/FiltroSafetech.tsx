import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { validarToken } from "@/lib/auth";
import { adminSafetech, COOKIE_SAFETECH } from "@/lib/safetech-carteira";

async function selecionar(form: FormData) {
  "use server";
  const store = await cookies();
  const token = store.get("kidy_session")?.value;
  const sessao = token ? await validarToken(token) : null;
  if (!adminSafetech(sessao)) redirect("/carteira");
  const visao = form.get("visao");
  if (visao !== "total" && visao !== "safetech") redirect("/carteira");
  store.set(COOKIE_SAFETECH, visao, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 43200 });
  redirect("/carteira");
}
export default async function FiltroSafetech({ sessao }: { sessao: Record<string, unknown> }) {
  if (!adminSafetech(sessao)) return null;
  const visao = (await cookies()).get(COOKIE_SAFETECH)?.value === "safetech" ? "safetech" : "total";
  return <form action={selecionar} style={{display:"flex",alignItems:"end",gap:12,flexWrap:"wrap",margin:"16px 0"}}>
    <label style={{display:"grid",gap:5,fontSize:13,fontWeight:600}}>Base de clientes
      <select name="visao" defaultValue={visao} style={{padding:10,border:"1px solid #cbd5e1",borderRadius:8,background:"#fff"}}>
        <option value="total">Total</option><option value="safetech">Cruzamento SAFETECH</option>
      </select>
    </label>
    <button type="submit" style={{padding:"10px 16px",border:0,borderRadius:8,background:"#1d4ed8",color:"white",cursor:"pointer"}}>Aplicar</button>
  </form>;
}
