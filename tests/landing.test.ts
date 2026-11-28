import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs do servidor de produção (sem tipos)
import { aplicarLanding, marcacao } from "../scripts/landing.mjs";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "cfc-landing-"));
const landing = await import("../src/server/landing");

const html = readFileSync(join(__dirname, "../public/landing/index.html"), "utf8");

describe("landing editável", () => {
  it("o HTML da landing tem os campos marcados (textos, imagens, botões de assinar, WhatsApp)", () => {
    expect((html.match(/data-tropa="t\d+"/g) ?? []).length).toBeGreaterThan(100);
    expect((html.match(/data-tropa-img="i\d+"/g) ?? []).length).toBe(13);
    expect((html.match(/data-tropa-link="checkout"/g) ?? []).length).toBeGreaterThanOrEqual(5);
    expect(html).toContain("wa.me/5521972896571");
  });

  it("aplica texto (com *destaque*), link de assinar em todos os botões, imagem e WhatsApp", () => {
    const h1 = html.match(/<h1[^>]*data-tropa="(t\d+)"/)![1];
    const out = aplicarLanding(html, { [h1]: "NOVO *TÍTULO*", checkout: "https://pay.cakto.com.br/novo", i1: "/api/landing-imagem/abc.png", whatsapp: "(21) 98888-7777" });
    expect(out).toMatch(new RegExp(`data-tropa="${h1}"[^>]*>NOVO <em>TÍTULO</em></h1>`));
    expect(out).not.toContain("pay.cakto.com.br/pis35vr_1311045");
    expect((out.match(/pay\.cakto\.com\.br\/novo/g) ?? []).length).toBe((html.match(/data-tropa-link="checkout"/g) ?? []).length);
    expect(out).toMatch(/data-tropa-img="i1"[^>]*|src="\/api\/landing-imagem\/abc\.png"/);
    expect(out).toContain("wa.me/5521988887777");
    expect(out).not.toContain("wa.me/5521972896571");
  });

  it("não deixa entrar HTML nem links perigosos", () => {
    expect(marcacao("<script>alert(1)</script> **ok**")).toBe("&lt;script&gt;alert(1)&lt;/script&gt; <b>ok</b>");
    const out = aplicarLanding(html, { checkout: "javascript:alert(1)", i1: "data:image/png;base64,AAA" });
    expect(out).not.toContain("javascript:alert");
    expect(out).not.toContain("data:image/png");
  });

  it("o painel valida o que salva; campo vazio volta ao original", () => {
    expect(() => landing.salvar({ x1: "a" }, "adm")).toThrow(/desconhecido/);
    expect(() => landing.salvar({ checkout: "http://site" }, "adm")).toThrow(/https/);
    expect(() => landing.salvar({ whatsapp: "123" }, "adm")).toThrow(/WhatsApp/);
    expect(landing.salvar({ t1: "  Oi  ", t2: "", whatsapp: "21972896571" }, "adm")).toEqual({ t1: "Oi", whatsapp: "21972896571" });
  });

  it("imagem enviada fica no disco e volta pelo endereço; tipo e tamanho são conferidos", () => {
    const url = landing.guardarImagem(Buffer.from("png-falso"), "image/png");
    expect(url).toMatch(/^\/api\/landing-imagem\/[a-f0-9]{24}\.png$/);
    expect(landing.lerImagem(url.split("/").pop()!)?.tipo).toBe("image/png");
    expect(() => landing.guardarImagem(Buffer.from("x"), "text/html")).toThrow(/PNG/);
    expect(landing.lerImagem("../../etc/passwd")).toBeNull();
  });
});
