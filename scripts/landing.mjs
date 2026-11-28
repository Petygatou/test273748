// Landing page editável pelo Painel ADM: aplica no HTML da landing o que o admin mudou
// (textos, links, imagens, link do checkout e WhatsApp da camisa) antes de entregar a página.
// Usado pelo servidor de produção (serve.mjs) e pelos testes.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Texto do painel → HTML seguro: **negrito**, *destaque laranja*, quebra de linha. */
export function marcacao(texto) {
  return esc(texto)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\n/g, "<br>");
}

const urlSegura = (u) => /^(https:\/\/|\/api\/landing-imagem\/)[^\s"'<>]+$/.test(String(u));

export function aplicarLanding(html, campos = {}) {
  let out = html;
  for (const [chave, valor] of Object.entries(campos)) {
    if (valor == null || valor === "") continue;
    if (/^t\d+$/.test(chave)) {
      const re = new RegExp(`(<([a-z0-9]+)\\b[^>]*\\bdata-tropa="${chave}"[^>]*>)([\\s\\S]*?)(</\\2>)`);
      out = out.replace(re, (_m, abre, _t, _meio, fecha) => abre + marcacao(valor) + fecha);
    } else if (/^i\d+$/.test(chave) && urlSegura(valor)) {
      out = out.replace(new RegExp(`<img\\b[^>]*\\bdata-tropa-img="${chave}"[^>]*>`), (tag) => tag.replace(/\bsrc="[^"]*"/, `src="${esc(valor)}"`));
    } else if (/^h\d+$/.test(chave) && urlSegura(valor)) {
      out = out.replace(new RegExp(`<a\\b[^>]*\\bdata-tropa-href="${chave}"[^>]*>`), (tag) => tag.replace(/\bhref="[^"]*"/, `href="${esc(valor)}"`));
    } else if (chave === "checkout" && urlSegura(valor)) {
      out = out.replace(/<a\b[^>]*\bdata-tropa-link="checkout"[^>]*>/g, (tag) => tag.replace(/\bhref="[^"]*"/, `href="${esc(valor)}"`));
    } else if (chave === "whatsapp") {
      const num = String(valor).replace(/\D/g, "");
      const comPais = num.length <= 11 ? `55${num}` : num;
      if (/^\d{12,13}$/.test(comPais)) out = out.replace(/wa\.me\/\d+/g, `wa.me/${comPais}`);
    }
  }
  return out;
}

/** Pasta de dados do servidor (mesma regra de src/server/db.ts → dataDir). */
export function pastaDados() {
  if (process.env.DATA_DIR) return process.env.DATA_DIR;
  const home = process.env.HOME;
  if (process.env.NODE_ENV === "production" && home && home !== "/") return join(home, "tropa-data");
  return join(process.cwd(), "data");
}

let cache = { marca: "", campos: {} };
/** Campos salvos no Painel ADM (coleção config-landing), relidos só quando o arquivo muda. */
export function camposSalvos() {
  const f = join(pastaDados(), "db", "config-landing.json");
  try {
    if (!existsSync(f)) return {};
    const st = statSync(f);
    const marca = `${st.mtimeMs}:${st.size}`;
    if (marca !== cache.marca) {
      const linhas = JSON.parse(readFileSync(f, "utf8"));
      cache = { marca, campos: linhas.find((l) => l.id === "landing")?.campos ?? {} };
    }
    return cache.campos;
  } catch {
    return cache.campos;
  }
}
