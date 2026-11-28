import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  Bot,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  Crown,
  FlaskConical,
  Goal,
  House,
  LayoutGrid,
  Newspaper,
  Radio,
  Search,
  Shield,
  Shirt,
  Swords,
  Trophy,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { AI_ENABLED } from "../lib/features";
import { countdown, timeAgo } from "../lib/format";
import { analysisQuery, liveQuery, metaQuery, mudancasQuery } from "../lib/queries";
import { useRealtime } from "../lib/realtime";
import { Avatar } from "./avatars";
import { GlobalSearch, type PageEntry } from "./GlobalSearch";
import { useScrollLock } from "./ui";
import { TourProvider, useTour } from "./Tour";
import { useAvisosAparelho } from "../lib/avisos";
import { RecebeTokenCartola } from "./CartolaConnect";
import { acessoQuery, paginaLivre, useAcesso } from "../lib/acesso";
import { Paywall } from "./Paywall";

/** Todas as seções ficam à vista: nada importante escondido em menus. */
const SECTIONS: PageEntry[] = [
  { to: "/", label: "Início", Icon: House, keywords: "home inicio resumo rodada capitaes" },
  { to: "/escalacao", label: "Escalar", Icon: Swords, keywords: "escalacao montar tropa time otimizador capitao" },
  { to: "/provaveis", label: "Prováveis", Icon: ClipboardList, keywords: "provaveis escalacoes titulares duvidas" },
  { to: "/estatisticas", label: "Estatísticas", Icon: BarChart3, keywords: "estatisticas mercado x1 duelo confrontos cedencia cruzamento scout" },
  { to: "/ao-vivo", label: "Ao Vivo", Icon: Radio, keywords: "ao vivo parciais placar" },
  { to: "/meu-time", label: "Meu Time", Icon: Shirt, keywords: "meu time conta cartola patrimonio" },
  { to: "/ligas", label: "Ligas", Icon: Trophy, keywords: "ligas classificacao ranking" },
  { to: "/noticias", label: "Notícias", Icon: Newspaper, keywords: "noticias desfalques lesao" },
  { to: "/comunidade", label: "Comunidade", Icon: Users, keywords: "comunidade feed stories enquete" },
  ...(AI_ENABLED ? [{ to: "/assistente", label: "Comandante", Icon: Bot, keywords: "assistente ia comandante chat" }] : []),
];

/** Páginas extras que entram na busca e no rodapé. */
const EXTRA: PageEntry[] = [
  { to: "/estatisticas", label: "Duelo X1", Icon: BarChart3, keywords: "x1 comparar duelo versus", search: { tab: "x1" } },
  { to: "/estatisticas", label: "Cruzamento de Scout", Icon: BarChart3, keywords: "cruzamento scout probabilidade finalizacoes desarmes adversario projecao", search: { tab: "cruzamento" } },
  { to: "/campinhos", label: "Campinhos", Icon: Goal, keywords: "campinhos gols assistencias posicao ataque defesa confronto lancar gols" },
  { to: "/modelo", label: "Precisão do modelo", Icon: FlaskConical, keywords: "modelo precisao backtest acerto" },
  { to: "/guia", label: "Guia do site", Icon: CircleHelp, keywords: "guia ajuda tour tutorial como usar" },
];

/** Notebook pequeno (lg, abaixo de xl): estas saem da barra do topo e vão para o menu "Mais". */
const SO_XL = new Set(["/noticias", "/comunidade"]);

/** Celular: só a barra de baixo — 4 atalhos principais + Menu com todo o resto. */
const MOBILE = ["/", "/escalacao", "/provaveis", "/ao-vivo"];

/** Uma linha sobre cada seção, para o Menu do celular. */
const HINTS: Record<string, string> = {
  "/": "Resumo da rodada e capitão",
  "/escalacao": "Monte a melhor tropa",
  "/provaveis": "Quem deve jogar em cada time",
  "/estatisticas": "Mercado, cruzamento de scout e cedência",
  "/ao-vivo": "Parciais e placares",
  "/meu-time": "Seu time do Cartola",
  "/ligas": "Classificação das suas ligas",
  "/noticias": "Lesões, desfalques e voltas",
  "/comunidade": "Feed e stories",
  "/assistente": "Pergunte ao Comandante",
  "/modelo": "Quanto o Tropa acerta",
  "/guia": "Aprenda a usar o site",
  "/conta": "Entrar, perfil e tropas salvas",
  "/admin": "Usuários e publicações",
};

/** Computador: as páginas que não cabem na barra (Campinhos, Duelo X1, Cruzamento…) num menu "Mais". */
function MaisMenu({ path }: { path: string }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setAberto(false), [path]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);
  const itens = [...SECTIONS.filter((s) => SO_XL.has(s.to)).map((s) => ({ ...s, soLg: true })), ...EXTRA.map((e) => ({ ...e, soLg: false }))];
  const ativo = EXTRA.some((e) => !e.search && isActive(path, e.to) && !SECTIONS.some((s) => s.to === e.to));
  const ativoLg = [...SO_XL].some((to) => isActive(path, to));
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        aria-haspopup="menu"
        className={`relative flex items-center gap-1 rounded-lg px-2.5 py-2 text-[13px] font-semibold whitespace-nowrap transition-colors ${
          ativo || aberto ? "text-[var(--color-ink)]" : "text-[var(--color-ink-3)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)]"
        }`}
      >
        Mais <ChevronDown size={14} aria-hidden className={`transition-transform ${aberto ? "rotate-180" : ""}`} />
        {(ativo || ativoLg) && <span className={`absolute inset-x-2.5 -bottom-[11px] h-0.5 rounded-full bg-[var(--color-brand)] ${ativo ? "" : "xl:hidden"}`} aria-hidden />}
      </button>
      {aberto && (
        <div role="menu" className="absolute top-full right-0 z-50 mt-2 w-72 rounded-2xl border border-[var(--color-line)] bg-[var(--color-surface-1)] p-1.5 shadow-2xl">
          {itens.map((e) => (
            <Link
              key={e.label}
              to={e.to}
              search={e.search as never}
              role="menuitem"
              onClick={() => setAberto(false)}
              className={`${e.soLg ? "flex xl:hidden" : "flex"} items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-[var(--color-surface-2)]`}
            >
              <e.Icon size={17} aria-hidden className="mt-0.5 shrink-0 text-[var(--color-brand)]" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--color-ink)]">{e.label}</span>
                {DICA_MAIS[e.label] && <span className="block text-xs text-[var(--color-ink-3)]">{DICA_MAIS[e.label]}</span>}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

const DICA_MAIS: Record<string, string> = {
  "Duelo X1": "Compare dois atletas lado a lado",
  "Cruzamento de Scout": "O que cada time faz × o que o adversário cede",
  Campinhos: "Gols e assistências por posição",
  "Precisão do modelo": "Quanto o Tropa acerta",
  "Guia do site": "Aprenda a usar cada página",
  Notícias: "Lesões, desfalques e voltas",
  Comunidade: "Feed e stories",
};

function Logo() {
  return (
    <Link to="/" className="flex shrink-0 items-center" aria-label="Tropa — início">
      <img src="/logo-sm.png" alt="Tropa" width={46} height={56} className="h-[54px] w-auto drop-shadow-[0_2px_8px_rgba(255,107,26,0.35)] lg:h-[62px]" />
    </Link>
  );
}

export function SyncBar() {
  const { data, isLoading, isError } = useQuery(metaQuery);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (isLoading) return <div className="h-6" />;
  if (isError || !data) return <div className="chip border-[var(--color-critical)]/40 text-[var(--color-critical-ink)]">Sem conexão com os dados</div>;
  const m = data.meta;
  const demo = m.source === "demo";
  const aberto = m.mercadoStatus === 1;
  const cd = countdown(m.fechamento, now);
  return (
    <div className="flex min-w-0 items-center gap-2 overflow-x-auto text-xs scrollbar-none" role="status">
      <span className={`chip ${aberto ? "border-[var(--color-good)]/40 text-[var(--color-good-ink)]" : "border-[var(--color-serious)]/40 text-[var(--color-serious)]"}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${aberto ? "bg-[var(--color-good)]" : "bg-[var(--color-serious)]"}`} aria-hidden />
        Mercado {aberto ? "aberto" : m.mercadoStatus === 2 ? "fechado" : "em manutenção"}
        {aberto && cd ? <span className="text-[var(--color-ink-2)]">· fecha em {cd}</span> : null}
      </span>
      <span className="chip">
        <Activity size={12} aria-hidden /> Rodada {m.rodada}
      </span>
      {!demo && (
        <span className="chip border-[var(--color-good)]/40 text-[var(--color-good-ink)]" title={m.importadoEm ? `Dados reais enviados ${timeAgo(m.importadoEm)}` : "Direto da API do Cartola"}>
          Dados reais
        </span>
      )}
      {demo ? (
        <span className="chip border-[var(--color-gold)]/40 text-[var(--color-gold)]" title={m.motivoDemo ? `Motivo: ${m.motivoDemo}` : undefined}>
          <FlaskConical size={12} aria-hidden /> Demonstração
        </span>
      ) : null}
      <span className="hidden text-[var(--color-ink-3)] sm:inline">atualizado {timeAgo(data.updatedAt)}</span>
    </div>
  );
}

/** Explica, em linguagem simples, por que o site está em demonstração. */
function DemoNotice() {
  const { data } = useQuery(metaQuery);
  const [open, setOpen] = useState(false);
  if (data?.meta.source !== "demo") return null;
  const motivo = data.meta.motivoDemo;
  return (
    <div className="mt-2 rounded-xl border border-[var(--color-gold)]/40 bg-[var(--color-gold)]/5 px-3 py-2 text-xs text-[var(--color-ink-2)]">
      <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <FlaskConical size={14} className="shrink-0 text-[var(--color-gold)]" aria-hidden />
        <span className="flex-1">
          <b className="text-[var(--color-gold)]">Modo Demonstração:</b> atletas e números fictícios porque o servidor não conseguiu acessar a API do Cartola.
        </span>
        <span className="font-semibold text-[var(--color-gold)] underline">{open ? "fechar" : "por quê?"}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-1 border-t border-[var(--color-gold)]/20 pt-2">
          <p>
            Motivo informado pelo servidor: <code className="rounded bg-black/30 px-1 py-0.5 break-all">{motivo ?? "não informado"}</code>
          </p>
          <p>
            O site sai sozinho deste modo assim que o servidor conseguir falar com <b>api.cartolafc.globo.com</b>. Se aparecer <code>DATA_MODE=demo</code>, apague essa variável do servidor.
          </p>
        </div>
      )}
    </div>
  );
}

/** Menu do celular: todas as seções numa grade, com uma linha explicando cada uma. */
function MobileMenu({ path, isAdmin, onClose }: { path: string; isAdmin: boolean; onClose: () => void }) {
  useScrollLock();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const itens: PageEntry[] = [
    ...SECTIONS.filter((s) => !MOBILE.includes(s.to)),
    ...EXTRA.filter((e) => e.to !== "/estatisticas"),
    { to: "/conta", label: "Minha conta", Icon: Users, keywords: "" },
    ...(isAdmin ? [{ to: "/admin", label: "Painel ADM", Icon: Shield, keywords: "" }] : []),
  ];
  return (
    <div className="fixed inset-0 z-30 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <button type="button" className="tour-fade absolute inset-0 bg-black/60" aria-label="Fechar menu" onClick={onClose} />
      <div className="tour-pop absolute inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] max-h-[75dvh] overflow-y-auto rounded-t-3xl border-t border-[var(--color-line)] bg-[var(--color-surface-1)] p-4 shadow-2xl shadow-black/60">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--color-surface-3)]" aria-hidden />
        <div className="grid grid-cols-2 gap-2">
          {itens.map(({ to, label, Icon, search }) => {
            const active = isActive(path, to) && !search;
            return (
              <Link
                key={label}
                to={to}
                search={search as never}
                onClick={onClose}
                aria-current={active ? "page" : undefined}
                className={`flex items-start gap-2.5 rounded-2xl border p-3 ${active ? "border-[var(--color-brand)]/50 bg-[var(--color-brand)]/10" : "border-[var(--color-line)] bg-[var(--color-surface-2)]"}`}
              >
                <Icon size={18} className="mt-0.5 shrink-0 text-[var(--color-brand)]" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm leading-tight font-bold">{label}</span>
                  {HINTS[to] && !search && <span className="mt-0.5 block text-[11px] leading-snug text-[var(--color-ink-3)]">{HINTS[to]}</span>}
                  {search && <span className="mt-0.5 block text-[11px] leading-snug text-[var(--color-ink-3)]">Compare dois atletas</span>}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function isActive(path: string, to: string) {
  return to === "/" ? path === "/" : path.startsWith(to);
}

export function Layout({ children }: { children: ReactNode }) {
  return (
    <TourProvider>
      <Shell>{children}</Shell>
    </TourProvider>
  );
}

/** Botão do Painel ADM com selo de avisos não vistos (login em aparelho novo). */
function AdminButton({ ativo }: { ativo: boolean }) {
  const { naoVistos } = useAvisosAparelho(true);
  const n = naoVistos.length;
  const alerta = naoVistos.some((a) => a.compartilhamento);
  return (
    <Link
      to="/admin"
      search={n ? { tab: "usuarios" } : {}}
      className={`relative flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--color-line)] ${ativo ? "text-[var(--color-brand)]" : "text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"}`}
      aria-label={n ? `Painel ADM: ${n} aviso(s) de aparelho novo` : "Painel ADM"}
      title={n ? `${n} aviso(s) de login em aparelho novo` : "Painel ADM"}
    >
      <Shield size={17} />
      {n > 0 && (
        <span
          className={`tabular absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white ring-2 ring-[var(--color-page)] ${alerta ? "bg-[var(--color-critical)]" : "bg-[var(--color-warning)] text-[#1a0a00]"}`}
        >
          {n > 9 ? "9+" : n}
        </span>
      )}
    </Link>
  );
}

function HelpButton() {
  const tour = useTour();
  return (
    <button
      type="button"
      data-tour="ajuda"
      onClick={tour.abrirConvite}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--color-line)] text-[var(--color-ink-3)] hover:border-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
      aria-label="Guia do site e tour"
      title="Guia do site e tour"
    >
      <CircleHelp size={18} />
    </button>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const qc = useQueryClient();
  // o servidor avisa quando algo mudou (status de atleta, mercado, notícia): atualiza tudo sem recarregar
  useRealtime(["dados"], () => {
    for (const q of [analysisQuery, metaQuery, liveQuery, mudancasQuery]) void qc.invalidateQueries({ queryKey: q.queryKey });
    void qc.invalidateQueries({ queryKey: ["backtest"] });
  });
  // pagamento confirmado pela Cakto (ou cortesia do admin): libera a página na hora
  useRealtime(["assinaturas"], () => void qc.invalidateQueries({ queryKey: acessoQuery.queryKey }));
  const acesso = useAcesso();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navegando = useRouterState({ select: (s) => s.status === "pending" });
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // itens que dependem do login só depois de montar: o servidor pode já saber quem é
  // (ex.: abrindo /admin direto) e o navegador ainda não — evita desenhar diferente
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);

  // atalhos de teclado: "/" ou Ctrl/Cmd+K abrem a busca
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]") != null;
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    setSearchOpen(false);
    setMenuOpen(false);
  }, [path]);

  const pages = [...SECTIONS, ...EXTRA, ...(auth.isAdmin ? [{ to: "/admin", label: "Painel ADM", Icon: Shield, keywords: "admin painel" }] : [])];

  return (
    <div className="flex min-h-dvh flex-col pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
      <header className="sticky top-0 z-30 border-b border-[var(--color-line)] bg-[var(--color-page)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl 2xl:max-w-screen-2xl items-center gap-3 px-4 py-1">
          <Logo />
          <nav data-tour="nav" className="hidden min-w-0 flex-1 items-center gap-0.5 lg:flex" aria-label="Principal">
            {SECTIONS.map(({ to, label, Icon }) => {
              const active = isActive(path, to);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={`relative ${SO_XL.has(to) ? "hidden xl:flex" : "flex"} items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                    active ? "text-[var(--color-ink)]" : "text-[var(--color-ink-3)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-ink)]"
                  }`}
                >
                  <Icon size={15} aria-hidden className={`hidden xl:block ${active ? "text-[var(--color-brand)]" : ""}`} />
                  {label}
                  {active && <span className="absolute inset-x-2.5 -bottom-[11px] h-0.5 rounded-full bg-[var(--color-brand)]" aria-hidden />}
                </Link>
              );
            })}
            <MaisMenu path={path} />
          </nav>
          <div className="flex-1 lg:hidden" />
          <button
            type="button"
            data-tour="busca-global"
            onClick={() => setSearchOpen(true)}
            className="flex h-10 items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-1)] px-3 text-sm text-[var(--color-ink-3)] hover:border-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
            aria-label="Buscar atleta, clube ou página"
          >
            <Search size={16} aria-hidden />
            <span className="hidden sm:inline lg:hidden 2xl:inline">Buscar</span>
            <kbd className="hidden rounded border border-[var(--color-line)] px-1.5 text-[10px] sm:inline">/</kbd>
          </button>
          {montado && acesso.data?.exigido && !acesso.data.liberado && (
            <Link to="/assinar" className="btn btn-primary h-10 shrink-0 px-3 text-sm">
              <Crown size={16} aria-hidden /> Assinar
            </Link>
          )}
          <HelpButton />
          {montado && auth.isAdmin && <AdminButton ativo={isActive(path, "/admin")} />}
          <Link to="/conta" aria-label="Minha conta" title={montado ? (auth.user ? auth.user.nome : "Entrar") : undefined} className="flex shrink-0 items-center gap-2">
            <Avatar k={auth.profile.avatar} size={36} />
            {!auth.user && auth.ready && <span className="hidden text-sm font-semibold text-[var(--color-ink-2)] sm:inline">Entrar</span>}
          </Link>
        </div>
      </header>

      <div className="mx-auto w-full max-w-7xl 2xl:max-w-screen-2xl px-4 pt-3">
        {/* na Início o topo já mostra rodada, mercado e contagem regressiva */}
        {path !== "/" && <SyncBar />}
        <DemoNotice />
      </div>
      {navegando && <div className="loading-bar" role="progressbar" aria-label="Carregando" />}
      <RecebeTokenCartola />
      <main key={path} className="animate-page mx-auto w-full max-w-7xl 2xl:max-w-screen-2xl flex-1 px-4 pt-3">
        {montado && acesso.data?.exigido && !acesso.data.liberado && !paginaLivre(path) ? <Paywall /> : children}
      </main>

      <footer className="mt-10 border-t border-[var(--color-line)] bg-[var(--color-surface-1)]/40">
        <div className="mx-auto grid max-w-7xl 2xl:max-w-screen-2xl gap-6 px-4 py-8 sm:grid-cols-[auto_1fr]">
          <img src="/logo-sm.png" alt="Tropa" width={70} height={86} className="h-20 w-auto" />
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            {[...SECTIONS, ...EXTRA, { to: "/conta", label: "Minha conta", Icon: Users, keywords: "" }].map((s) => (
              <Link key={s.label} to={s.to} search={s.search as never} className="text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
                {s.label}
              </Link>
            ))}
            <p className="col-span-full mt-3 text-xs text-[var(--color-ink-3)]">
              Tropa — o site da mitagem. Projeções do nosso modelo estatístico; não é afiliado à Globo nem ao Cartola FC. Fórmula de valorização (mínimo para valorizar):{" "}
              <a href="https://x.com/canalitico" target="_blank" rel="noopener noreferrer" className="underline hover:text-[var(--color-ink)]">
                CartolaAnalítico
              </a>
              .
            </p>
          </div>
        </div>
      </footer>

      {/* celular: a única navegação — 4 atalhos + Menu */}
      <nav
        data-tour="nav"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--color-line)] bg-[var(--color-surface-1)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        aria-label="Atalhos"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {MOBILE.map((to) => {
            const s = SECTIONS.find((x) => x.to === to)!;
            const active = isActive(path, to) && !menuOpen;
            return (
              <Link key={to} to={to} aria-current={active ? "page" : undefined} className="flex flex-col items-center gap-0.5 py-2 text-[10px] font-semibold">
                <s.Icon size={21} aria-hidden className={active ? "text-[var(--color-brand)]" : "text-[var(--color-ink-3)]"} />
                <span className={active ? "text-[var(--color-ink)]" : "text-[var(--color-ink-3)]"}>{s.label}</span>
              </Link>
            );
          })}
          {(() => {
            // Menu fica aceso quando a página atual não é um dos 4 atalhos
            const fora = !MOBILE.some((to) => isActive(path, to));
            const aceso = menuOpen || fora;
            return (
              <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen} className="flex flex-col items-center gap-0.5 py-2 text-[10px] font-semibold">
                <LayoutGrid size={21} aria-hidden className={aceso ? "text-[var(--color-brand)]" : "text-[var(--color-ink-3)]"} />
                <span className={aceso ? "text-[var(--color-ink)]" : "text-[var(--color-ink-3)]"}>Menu</span>
              </button>
            );
          })()}
        </div>
      </nav>
      {menuOpen && <MobileMenu path={path} isAdmin={auth.isAdmin} onClose={() => setMenuOpen(false)} />}

      <GlobalSearch pages={pages} open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
