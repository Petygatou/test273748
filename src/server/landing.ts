/**
 * Landing page editável (somente servidor): guarda o que o admin muda no painel. Quem aplica
 * no HTML é scripts/landing.mjs (no servidor de produção, antes de entregar /landing/).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, db } from "./db";

const CHAVE = /^(t\d{1,4}|i\d{1,3}|h\d{1,3}|checkout|whatsapp)$/;
const URL_OK = /^(https:\/\/|\/api\/landing-imagem\/)[^\s"'<>]+$/;

export function campos(): Record<string, string> {
  return db.configLanding.get("landing")?.campos ?? {};
}

export function salvar(novos: Record<string, string>, por: string) {
  const limpo: Record<string, string> = {};
  for (const [k, vBruto] of Object.entries(novos)) {
    if (!CHAVE.test(k)) throw new Error(`Campo desconhecido: ${k}`);
    const v = String(vBruto ?? "").trim();
    if (!v) continue; // vazio = volta ao texto original
    if (v.length > 2000) throw new Error("Texto grande demais (máx. 2.000 caracteres).");
    if ((k.startsWith("i") || k.startsWith("h") || k === "checkout") && !URL_OK.test(v)) throw new Error(`O link “${v.slice(0, 60)}” precisa começar com https://`);
    if (k === "whatsapp" && !/^\d{10,13}$/.test(v.replace(/\D/g, ""))) throw new Error("WhatsApp inválido: use DDD + número, ex.: 21972896571.");
    limpo[k] = v;
  }
  db.configLanding.put({ id: "landing", campos: limpo, atualizadoEm: new Date().toISOString(), por });
  return limpo;
}

/* ------------------------------ imagens ------------------------------ */

export const TIPOS_IMAGEM: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
export const MAX_IMAGEM = 5 * 1024 * 1024;
const pasta = () => join(dataDir(), "landing-img");

/** Guarda a imagem no disco do servidor (nome = hash do conteúdo) e devolve o endereço. */
export function guardarImagem(bytes: Buffer, tipo: string): string {
  const ext = TIPOS_IMAGEM[tipo];
  if (!ext) throw new Error("Envie PNG, JPG, WEBP ou GIF.");
  if (bytes.length > MAX_IMAGEM) throw new Error("Imagem grande demais (máx. 5 MB).");
  if (!bytes.length) throw new Error("Imagem vazia.");
  const nome = `${createHash("sha256").update(bytes).digest("hex").slice(0, 24)}.${ext}`;
  mkdirSync(pasta(), { recursive: true });
  const f = join(pasta(), nome);
  if (!existsSync(f)) writeFileSync(f, bytes);
  return `/api/landing-imagem/${nome}`;
}

export function lerImagem(nome: string): { bytes: Buffer; tipo: string } | null {
  if (!/^[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(nome)) return null;
  const f = join(pasta(), nome);
  if (!existsSync(f)) return null;
  const ext = nome.split(".")[1];
  const tipo = Object.entries(TIPOS_IMAGEM).find(([, e]) => e === ext)![0];
  return { bytes: readFileSync(f), tipo };
}
