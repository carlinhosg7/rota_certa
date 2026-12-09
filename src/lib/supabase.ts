import { createClient } from "@supabase/supabase-js";

const url = (process.env.SUPABASE_URL || "").trim();
const key = (process.env.SUPABASE_SECRET_KEY || "").trim();

if (!url) throw new Error("SUPABASE_URL nao configurada.");
if (!key) throw new Error("SUPABASE_SECRET_KEY nao configurada.");

const aguardar = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms));

const fetchSeguro: typeof fetch = async (input, init) => {
  const metodo = (
    init?.method ||
    (input instanceof Request ? input.method : "GET")
  ).toUpperCase();

  const leitura = metodo === "GET" || metodo === "HEAD";

  for (let tentativa = 1; ; tentativa++) {
    const resposta = await fetch(input, init);

    if (
      !leitura ||
      resposta.status !== 401 ||
      tentativa >= 5
    ) {
      return resposta;
    }

    const corpo = await resposta.clone().text();

    if (!/JWT issued at future/i.test(corpo)) {
      return resposta;
    }

    console.warn(
      `[SUPABASE] JWT temporariamente invalido. Tentativa ${tentativa}/5`
    );

    await resposta.body?.cancel();

    await aguardar(tentativa * 1500);
  }
};

export const supabase = createClient(url, key, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  },
  global: {
    fetch: fetchSeguro
  }
});