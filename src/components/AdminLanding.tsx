import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, ImageUp, Link2, RotateCcw, Save, Search, Type } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { adminLandingFn, salvarLandingFn } from "../server/fnsConta";
import { Alert, Card, SectionTitle } from "./ui";

/** Um campo editável da landing, lido do HTML original. */
interface Campo {
  chave: string;
  tipo: "texto" | "imagem" | "link";
  grupo: string;
  rotulo: string;
  padrao: string;
}

const WHATS_PADRAO = "21972896571";

/** HTML do elemento → texto do painel: **negrito**, *destaque*, quebra de linha. */
function paraMarcacao(html: string): string {
  const t = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<em>([\s\S]*?)<\/em>/gi, "*$1*")
    .replace(/<[^>]+>/g, "");
  const el = document.createElement("textarea");
  el.innerHTML = t;
  return el.value
    .replace(/\s+\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function rotuloDe(el: Element): string {
  const c = el.className || "";
  if (el.tagName === "H1") return "Título principal";
  if (el.tagName === "H2") return "Título da seção";
  if (el.tagName === "H3") return "Título do cartão";
  if (/kicker|eyebrow/.test(c) || el.closest(".eyebrow")) return "Etiqueta";
  if (/amount/.test(c)) return "Preço";
  if (/big/.test(c)) return "Número em destaque";
  if (el.tagName === "LI") return "Item da lista";
  if (el.tagName === "A" || el.tagName === "BUTTON" || /btn/.test(c)) return "Botão / link";
  if (el.tagName === "STRONG") return "Número / destaque";
  if (el.tagName === "LABEL") return "Rótulo do formulário";
  if (el.tagName === "FIGCAPTION") return "Legenda da imagem";
  if (/ico/.test(c)) return "Ícone (emoji)";
  if (/note/.test(c) || el.tagName === "SMALL") return "Observação";
  return "Texto";
}

function grupoDe(el: Element): string {
  if (el.closest("header")) return "Topo (menu)";
  if (el.closest("footer")) return "Rodapé";
  if (el.closest(".mobilecta") || el.classList.contains("mobilecta")) return "Botão fixo do celular";
  const sec = el.closest("section");
  if (!sec) return "Outros";
  if (sec.classList.contains("hero")) return "Início (primeira tela)";
  const k = sec.querySelector(".kicker");
  const nome = (k?.textContent || sec.querySelector("h2")?.textContent || "Seção").replace(/\s+/g, " ").trim();
  return nome.length > 48 ? `${nome.slice(0, 48)}…` : nome;
}

/** Lê do HTML original da landing todos os campos marcados como editáveis. */
function lerCampos(html: string): { campos: Campo[]; checkout: string } {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out: Campo[] = [];
  doc.querySelectorAll("[data-tropa], [data-tropa-img], [data-tropa-href]").forEach((el) => {
    const t = el.getAttribute("data-tropa");
    if (t) out.push({ chave: t, tipo: "texto", grupo: grupoDe(el), rotulo: rotuloDe(el), padrao: paraMarcacao(el.innerHTML) });
    const i = el.getAttribute("data-tropa-img");
    if (i) out.push({ chave: i, tipo: "imagem", grupo: grupoDe(el), rotulo: el.getAttribute("alt") || "Imagem", padrao: `/landing/${el.getAttribute("src")}` });
    const h = el.getAttribute("data-tropa-href");
    if (h) out.push({ chave: h, tipo: "link", grupo: "Links", rotulo: `Link: ${paraMarcacao(el.innerHTML) || "sem texto"}`, padrao: el.getAttribute("href") ?? "" });
  });
  const checkout = doc.querySelector('[data-tropa-link="checkout"]')?.getAttribute("href") ?? "";
  return { campos: out, checkout };
}

/** Painel ADM → Landing: tudo o que aparece na landing page, editável sem mexer em código. */
export function AdminLanding() {
  const qc = useQueryClient();
  const salvo = useQuery({ queryKey: ["admin-landing"], queryFn: () => adminLandingFn() });
  const original = useQuery({ queryKey: ["landing-original"], queryFn: async () => lerCampos(await (await fetch("/landing/index.html?original=1")).text()), staleTime: Infinity });
  const [edicoes, setEdicoes] = useState<Record<string, string>>({});
  const [busca, setBusca] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [enviando, setEnviando] = useState<string | null>(null);

  // começa com o que já está salvo
  useEffect(() => {
    if (salvo.data) setEdicoes(salvo.data.campos);
  }, [salvo.data]);

  const padroes = useMemo(() => {
    const m: Record<string, string> = { whatsapp: WHATS_PADRAO, checkout: original.data?.checkout ?? "" };
    for (const c of original.data?.campos ?? []) m[c.chave] = c.padrao;
    return m;
  }, [original.data]);
  const valor = (k: string) => edicoes[k] ?? padroes[k] ?? "";
  const mudar = (k: string, v: string) => setEdicoes((e) => ({ ...e, [k]: v }));
  const restaurar = (k: string) =>
    setEdicoes((e) => {
      const { [k]: _fora, ...resto } = e;
      return resto;
    });
  // só vai para o servidor o que difere do original
  const mudancas = useMemo(() => Object.fromEntries(Object.entries(edicoes).filter(([k, v]) => v.trim() && v.trim() !== (padroes[k] ?? "").trim())), [edicoes, padroes]);
  const pendentes = useMemo(() => {
    const salvos = salvo.data?.campos ?? {};
    const chaves = new Set([...Object.keys(mudancas), ...Object.keys(salvos)]);
    return [...chaves].filter((k) => (mudancas[k] ?? "") !== (salvos[k] ?? "")).length;
  }, [mudancas, salvo.data]);

  const grupos = useMemo(() => {
    const n = busca.trim().toLowerCase();
    const m = new Map<string, Campo[]>();
    for (const c of original.data?.campos ?? []) {
      if (c.tipo !== "texto") continue;
      if (n && !`${c.rotulo} ${c.grupo} ${valor(c.chave)}`.toLowerCase().includes(n)) continue;
      m.set(c.grupo, [...(m.get(c.grupo) ?? []), c]);
    }
    return [...m];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [original.data, busca, edicoes, padroes]);

  const salvar = async () => {
    setSalvando(true);
    setMsg(null);
    try {
      await salvarLandingFn({ data: { campos: mudancas } });
      await qc.invalidateQueries({ queryKey: ["admin-landing"] });
      setMsg({ ok: true, t: "Salvo. A landing já está com as mudanças." });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : "Falha ao salvar." });
    } finally {
      setSalvando(false);
    }
  };

  const enviarImagem = async (chave: string, arquivo: File) => {
    setEnviando(chave);
    setMsg(null);
    try {
      const r = await fetch("/api/landing-imagem", { method: "POST", headers: { "Content-Type": arquivo.type }, body: arquivo });
      const j = (await r.json()) as { url?: string; error?: string };
      if (!r.ok || !j.url) throw new Error(j.error ?? "Falha ao enviar.");
      mudar(chave, j.url);
      setMsg({ ok: true, t: "Imagem enviada. Clique em Salvar para publicar." });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : "Falha ao enviar." });
    } finally {
      setEnviando(null);
    }
  };

  if (salvo.error || original.error) return <Alert tone="critical">Não deu para carregar a landing. Recarregue a página.</Alert>;
  if (!salvo.data || !original.data) return <div className="h-40 animate-pulse rounded-2xl bg-[var(--color-surface-2)]" />;
  const imagens = original.data.campos.filter((c) => c.tipo === "imagem");
  const links = original.data.campos.filter((c) => c.tipo === "link");
  const mudou = (k: string) => (edicoes[k] ?? "").trim() !== "" && edicoes[k].trim() !== (padroes[k] ?? "").trim();
  const BotaoRestaurar = ({ k }: { k: string }) =>
    mudou(k) ? (
      <button
        type="button"
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
        onClick={() => restaurar(k)}
        title="Voltar ao original"
      >
        <RotateCcw size={12} aria-hidden /> original
      </button>
    ) : null;

  return (
    <div className="space-y-4 pb-20">
      <Card className="p-4">
        <SectionTitle
          icon={<Link2 size={18} />}
          title="Landing page"
          subtitle="Tudo o que aparece em tropadamitagem.site para quem ainda não entrou. Mude e clique em Salvar: a página muda na hora."
          right={
            <a href="/landing/" target="_blank" rel="noopener noreferrer" className="btn shrink-0">
              <ExternalLink size={15} aria-hidden /> Ver landing
            </a>
          }
        />
        <p className="text-xs text-[var(--color-ink-3)]">
          Dica: <b>**negrito**</b> e <b>*destaque laranja*</b> funcionam nos textos. Campo vazio = volta ao texto original.
        </p>
      </Card>

      <Card className="space-y-3 p-4">
        <h3 className="font-semibold">Links e contato</h3>
        <label className="block space-y-1">
          <span className="flex items-center justify-between text-xs font-semibold text-[var(--color-ink-3)]">
            Link dos botões de assinar (todos os botões “Entrar para a Tropa”) <BotaoRestaurar k="checkout" />
          </span>
          <input className="input" value={valor("checkout")} onChange={(e) => mudar("checkout", e.target.value)} aria-label="Link do checkout da landing" />
        </label>
        <label className="block space-y-1">
          <span className="flex items-center justify-between text-xs font-semibold text-[var(--color-ink-3)]">
            WhatsApp que recebe os pedidos da camisa (DDD + número) <BotaoRestaurar k="whatsapp" />
          </span>
          <input className="input" inputMode="tel" value={valor("whatsapp")} onChange={(e) => mudar("whatsapp", e.target.value)} aria-label="WhatsApp da camisa" />
        </label>
        {links.map((c) => (
          <label key={c.chave} className="block space-y-1">
            <span className="flex items-center justify-between text-xs font-semibold text-[var(--color-ink-3)]">
              {c.rotulo} <BotaoRestaurar k={c.chave} />
            </span>
            <input className="input" value={valor(c.chave)} onChange={(e) => mudar(c.chave, e.target.value)} aria-label={c.rotulo} />
          </label>
        ))}
      </Card>

      <Card className="p-4">
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          <ImageUp size={17} aria-hidden /> Imagens
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {imagens.map((c) => (
            <div key={c.chave} className="space-y-1.5 rounded-xl border border-[var(--color-line)] p-2">
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-black/40">
                <img src={valor(c.chave)} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
              </div>
              <div className="truncate text-[11px] text-[var(--color-ink-3)]" title={c.rotulo}>
                {c.grupo} · {c.rotulo}
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="btn cursor-pointer px-2 py-1 text-xs">
                  {enviando === c.chave ? "Enviando…" : "Trocar"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void enviarImagem(c.chave, f);
                      e.target.value = "";
                    }}
                  />
                </label>
                <BotaoRestaurar k={c.chave} />
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="space-y-3 p-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <Type size={17} aria-hidden /> Textos, números e preços
        </h3>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-ink-3)]" aria-hidden />
          <input className="input pl-9" placeholder="Buscar texto (ex.: 119,99, camisa, ranking)" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar texto da landing" />
        </div>
        {grupos.map(([grupo, campos]) => (
          <details key={grupo} className="group rounded-xl border border-[var(--color-line)]" open={Boolean(busca.trim())}>
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-sm font-semibold">
              {grupo}
              <span className="text-xs font-normal text-[var(--color-ink-3)]">
                {campos.length} {campos.length === 1 ? "campo" : "campos"}
                {campos.some((c) => mudou(c.chave)) ? " · editado" : ""}
              </span>
            </summary>
            <div className="space-y-3 border-t border-[var(--color-line)] p-3">
              {campos.map((c) => {
                const v = valor(c.chave);
                return (
                  <label key={c.chave} className="block space-y-1">
                    <span className="flex items-center justify-between text-xs font-semibold text-[var(--color-ink-3)]">
                      {c.rotulo} <BotaoRestaurar k={c.chave} />
                    </span>
                    {v.length > 70 || v.includes("\n") ? (
                      <textarea className="input min-h-[72px] resize-y" value={v} onChange={(e) => mudar(c.chave, e.target.value)} aria-label={`${c.grupo}: ${c.rotulo}`} />
                    ) : (
                      <input className="input" value={v} onChange={(e) => mudar(c.chave, e.target.value)} aria-label={`${c.grupo}: ${c.rotulo}`} />
                    )}
                  </label>
                );
              })}
            </div>
          </details>
        ))}
        {!grupos.length && <p className="text-sm text-[var(--color-ink-3)]">Nenhum texto com “{busca}”.</p>}
      </Card>

      <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 px-3 lg:bottom-4">
        <div className="mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface-1)]/95 p-2.5 shadow-2xl backdrop-blur">
          <span className="min-w-0 flex-1 truncate text-sm" role="status">
            {msg ? (
              <span className={msg.ok ? "text-[var(--color-good-ink)]" : "text-[var(--color-critical-ink)]"}>{msg.t}</span>
            ) : pendentes ? (
              `${pendentes} alteração(ões) não salva(s)`
            ) : (
              "Tudo salvo"
            )}
          </span>
          <button type="button" className="btn btn-primary shrink-0" disabled={salvando || !pendentes} onClick={salvar}>
            <Save size={15} aria-hidden /> {salvando ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}
