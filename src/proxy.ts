import { NextRequest, NextResponse } from "next/server";
import { validarToken } from "@/lib/auth";
import { ehGiselle, giselleB2B } from "@/lib/giselle-b2b";

export async function proxy(req: NextRequest) {
  const token = req.cookies.get("kidy_session")?.value;
  if (!token) return NextResponse.next();
  const u = await validarToken(token);
  if (!u || !ehGiselle(u)) return NextResponse.next();
  const path = req.nextUrl.pathname.replace(/\/+$/, "") || "/";
  const under = (p: string) => path === p || path.startsWith(p + "/");
  const session = ["/", "/trocar-senha", "/api/auth", "/api/auth/logout", "/api/session", "/api/trocar-senha"].includes(path);
  const blocked = ["/admin", "/api/admin", "/share", "/api/share", "/carteira/por-representante", "/campanhas-representantes", "/campanha/projecao", "/api/campanha/projecao", "/campanha/clientes", "/campanha/homologacao", "/api/campanha/homologacao", "/campanha/marketing", "/api/campanha/marketing", "/campanha/treinamentos/teste"].some(under) || path === "/campanha" || (path === "/api/campanha" && req.nextUrl.searchParams.get("visao") !== "metas");
  if (blocked || (!giselleB2B(u) && !session)) {
    if (under("/api")) return NextResponse.json({ erro: "Acesso restrito" }, { status: 403 });
    return NextResponse.redirect(new URL(giselleB2B(u) ? "/dashboard" : "/", req.url));
  }
  return NextResponse.next();
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
