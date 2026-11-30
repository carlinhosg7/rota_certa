import "server-only";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";

function obterChaveJWT(): Uint8Array {
    const segredo = (process.env.JWT_SECRET || "").trim();
    const chave = new TextEncoder().encode(segredo);

    if (
        chave.byteLength < 32 ||
        segredo === "KIDY_SALES_INTELLIGENCE_2026"
    ) {
        throw new Error("JWT_SECRET ausente ou inseguro.");
    }

    return chave;
}

export type UsuarioSessao = {
    id: string | number;
    usuario: string;
    nome: string | null;
    perfil: string;
    codigo_representante: string | null;
    codigo_supervisor: string | null;
    supervisor: string | null;
    gerente: string | null;
};

export async function gerarToken(usuario: UsuarioSessao) {
    return new SignJWT({ ...usuario })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("12h")
        .sign(obterChaveJWT());
}

export async function validarToken(
    token: string
): Promise<JWTPayload | null> {
    try {
        const { payload } = await jwtVerify(
            token,
            obterChaveJWT(),
            { algorithms: ["HS256"] }
        );

        return payload;
    } catch {
        return null;
    }
}