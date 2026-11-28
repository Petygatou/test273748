/**
 * Banco de dados próprio, em arquivos JSON (somente servidor).
 *
 * Sem serviços externos: cada coleção é um arquivo em DATA_DIR/db, mantido em
 * memória e gravado de forma atômica (arquivo temporário + rename) logo após
 * cada mudança. Para o porte do app (milhares de posts/usuários) é simples,
 * rápido e fácil de fazer backup — basta copiar a pasta DATA_DIR.
 *
 * Cada mudança emite um evento (tópico) usado pelo tempo real (SSE).
 */
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pipeline, remoteEnabled, type Cmd } from "./remote";
import type { AtletaScoutRow, RodadaScoutRow, SyncLogRow, TemporadaScoutRow } from "./scoutStore";

/**
 * Pasta do banco, mídias e snapshots:
 *  - DATA_DIR, se definida;
 *  - na Vercel, /tmp (disco temporário: use o Upstash lá);
 *  - em produção (npm start), uma pasta FORA do app, na pasta pessoal do servidor: hospedagens
 *    como a Hostinger recriam a pasta do app a cada deploy, e os dados não podem ir junto;
 *  - em desenvolvimento, ./data.
 */
export function dataDir(): string {
  if (process.env.DATA_DIR) return process.env.DATA_DIR;
  if (process.env.VERCEL) return "/tmp/cfc-data";
  const home = process.env.HOME;
  if (process.env.NODE_ENV === "production" && home && home !== "/") return join(home, "tropa-data");
  return join(process.cwd(), "data");
}

export const events = new EventEmitter();
events.setMaxListeners(1000);

export type Topic = "community" | "alerts" | "overrides" | "users" | "dados" | "campinhos" | "assinaturas";

/** Avisa os navegadores abertos (SSE) que um tópico mudou. */
export const emit = (topic: Topic) => events.emit("change", topic);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry: Collection<any>[] = [];

export class Collection<T extends { id: string }> {
  private rows = new Map<string, T>();
  private loaded = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** mudanças ainda não enviadas ao Redis (null = apagado) */
  dirty = new Map<string, T | null>();
  /** versão do Redis que esta instância já tem em memória (-1 = desconhecida) */
  remoteVer = -1;
  /**
   * Mudanças desta instância ainda não gravadas no disco (null = apagado). A hospedagem pode
   * rodar vários processos do app com o mesmo disco: antes de ler ou gravar, cada um confere se
   * o arquivo mudou por outro processo, relê e põe por cima só o que ele mesmo mudou — assim
   * ninguém sobrescreve com uma cópia velha o que outro acabou de salvar (ex.: conta nova).
   */
  private pend = new Map<string, T | null>();
  /** marca (data + tamanho) do arquivo na última leitura/gravação deste processo */
  private marcaDisco = "";

  constructor(
    private name: string,
    private topic?: Topic,
  ) {
    registry.push(this);
  }

  get key() {
    return `tropa:db:${this.name}`;
  }
  get verKey() {
    return `tropa:db:${this.name}:v`;
  }

  private mark(id: string, row: T | null) {
    this.pend.set(id, row);
    if (remoteEnabled()) this.dirty.set(id, row);
  }

  private marcaAtual(): string {
    try {
      const st = statSync(this.file());
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return "";
    }
  }

  /** Lê o disco e põe por cima as mudanças locais ainda não gravadas. */
  private lerDisco() {
    const rows = new Map<string, T>();
    try {
      const f = this.file();
      if (existsSync(f)) for (const r of JSON.parse(readFileSync(f, "utf8")) as T[]) rows.set(r.id, r);
      this.marcaDisco = this.marcaAtual();
    } catch (err) {
      console.error(`[db] falha ao ler ${this.name}:`, err);
      return; // arquivo no meio de uma gravação: fica com o que está em memória
    }
    for (const [id, r] of this.pend) r ? rows.set(id, r) : rows.delete(id);
    this.rows = rows;
  }

  /** Troca o conteúdo pelo do Redis, mantendo por cima o que esta instância ainda não enviou. */
  replaceFromRemote(flat: string[], ver: number) {
    const rows = new Map<string, T>();
    for (let i = 0; i + 1 < flat.length; i += 2) {
      try {
        rows.set(flat[i], JSON.parse(flat[i + 1]) as T);
      } catch {
        /* linha corrompida: ignora */
      }
    }
    for (const [id, r] of this.dirty) r ? rows.set(id, r) : rows.delete(id);
    this.rows = rows;
    this.loaded = true;
    this.remoteVer = ver;
  }

  /** Primeira vez com Redis vazio: envia o que havia no disco (migração). */
  seedRemoteFromLocal() {
    for (const r of this.all()) this.dirty.set(r.id, r);
  }

  private file() {
    return join(dataDir(), "db", `${this.name}.json`);
  }

  private load() {
    if (!this.loaded) {
      this.loaded = true;
      this.lerDisco();
      return;
    }
    // sem Redis, o disco é a verdade: se outro processo gravou, relê
    if (!remoteEnabled() && this.marcaAtual() !== this.marcaDisco) this.lerDisco();
  }

  private persist(silent = false) {
    if (this.topic && !silent) events.emit("change", this.topic);
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 25);
  }

  flush() {
    try {
      mkdirSync(join(dataDir(), "db"), { recursive: true });
      const f = this.file();
      // outro processo gravou depois da nossa última leitura: junta antes de gravar
      if (!remoteEnabled() && this.marcaAtual() !== this.marcaDisco) this.lerDisco();
      const tmp = `${f}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify([...this.rows.values()]));
      renameSync(tmp, f);
      this.marcaDisco = this.marcaAtual();
      this.pend.clear();
    } catch (err) {
      console.error(`[db] falha ao gravar ${this.name}:`, err);
    }
  }

  all(): T[] {
    this.load();
    return [...this.rows.values()];
  }

  get(id: string): T | undefined {
    this.load();
    return this.rows.get(id);
  }

  filter(fn: (r: T) => boolean): T[] {
    return this.all().filter(fn);
  }

  find(fn: (r: T) => boolean): T | undefined {
    return this.all().find(fn);
  }

  put(row: T): T {
    this.load();
    this.rows.set(row.id, row);
    this.mark(row.id, row);
    this.persist();
    return row;
  }

  /** `silent`: grava sem avisar os navegadores (ex.: registrar último acesso). */
  update(id: string, patch: Partial<T>, silent = false): T | undefined {
    const cur = this.get(id);
    if (!cur) return undefined;
    const next = { ...cur, ...patch, id };
    this.rows.set(id, next);
    this.mark(id, next);
    this.persist(silent);
    return next;
  }

  remove(id: string): boolean {
    this.load();
    const ok = this.rows.delete(id);
    if (ok) {
      this.mark(id, null);
      this.persist();
    }
    return ok;
  }

  removeWhere(fn: (r: T) => boolean): number {
    let n = 0;
    for (const r of this.all())
      if (fn(r) && this.rows.delete(r.id)) {
        this.mark(r.id, null);
        n++;
      }
    if (n) this.persist();
    return n;
  }

  /** Só para testes. */
  _reset() {
    this.rows.clear();
    this.dirty.clear();
    this.pend.clear();
    this.marcaDisco = this.marcaAtual();
    this.remoteVer = -1;
    this.loaded = true;
  }
}

/**
 * Início de cada requisição: traz do Redis as coleções que outra instância mudou
 * (uma leitura das versões; só baixa o conteúdo do que mudou). Sem Redis, não faz nada.
 */
export async function syncRemote(): Promise<void> {
  if (!remoteEnabled()) return;
  try {
    const [vers] = (await pipeline([["MGET", ...registry.map((c) => c.verKey)]])) as [Array<string | null>];
    const velhas: Array<{ c: (typeof registry)[number]; ver: number }> = [];
    registry.forEach((c, i) => {
      const v = vers[i];
      if (v == null) {
        // coleção nunca gravada no Redis: começa a partir do disco local (se houver algo)
        if (c.remoteVer === -1) {
          c.seedRemoteFromLocal();
          c.remoteVer = 0;
        }
      } else if (Number(v) !== c.remoteVer) velhas.push({ c, ver: Number(v) });
    });
    if (!velhas.length) return;
    const res = await pipeline(velhas.map(({ c }) => ["HGETALL", c.key]));
    velhas.forEach(({ c, ver }, i) => c.replaceFromRemote((res[i] as string[]) ?? [], ver));
  } catch (err) {
    console.error("[db] falha ao sincronizar com o Redis:", err);
  }
}

/** Fim de cada requisição: envia as mudanças desta instância para o Redis. */
export async function flushRemote(): Promise<void> {
  if (!remoteEnabled()) return;
  const sujas = registry.filter((c) => c.dirty.size);
  if (!sujas.length) return;
  const cmds: Cmd[] = [];
  const envios = sujas.map((c) => {
    const lote = new Map(c.dirty);
    c.dirty.clear();
    const grava = [...lote.values()].filter((r): r is NonNullable<typeof r> => r != null);
    const apaga = [...lote].filter(([, r]) => r == null).map(([id]) => id);
    if (grava.length) cmds.push(["HSET", c.key, ...grava.flatMap((r) => [r.id, JSON.stringify(r)])]);
    if (apaga.length) cmds.push(["HDEL", c.key, ...apaga]);
    cmds.push(["INCR", c.verKey]);
    return { c, lote, idx: cmds.length - 1, antes: c.remoteVer };
  });
  try {
    const out = await pipeline(cmds);
    for (const e of envios) {
      const v = Number(out[e.idx]);
      // se outra instância gravou no meio, a próxima sincronização baixa tudo de novo
      e.c.remoteVer = v === e.antes + 1 ? v : -2;
    }
  } catch (err) {
    console.error("[db] falha ao gravar no Redis:", err);
    // devolve para a fila: vai na próxima requisição
    for (const e of envios) for (const [id, r] of e.lote) if (!e.c.dirty.has(id)) e.c.dirty.set(id, r);
  }
}

/* ------------------------------ modelos ------------------------------ */

export type AvatarKey = "aguia" | "leao" | "astronauta" | "gladiador" | "robo" | "capitao" | "lobo" | "estrategista";

export interface UserRow {
  id: string;
  email: string;
  nome: string;
  bio: string;
  avatar: AvatarKey;
  salt: string;
  hash: string;
  admin: boolean;
  criadoEm: string;
  /** última requisição autenticada (gravada no máximo 1 vez por minuto) */
  ultimoAcesso?: string;
  ultimoLogin?: string;
  logins?: number;
  /** resumo do aparelho no último login, ex.: "Android · Chrome" */
  dispositivo?: string;
  bloqueado?: boolean;
  bloqueadoEm?: string;
  /** sobe quando o admin desconecta todos os aparelhos: sessões antigas deixam de valer */
  sessaoVersao?: number;
  /** marca (hash) do ADMIN_PASSWORD já aplicado a esta conta: a variável só volta a valer se mudar */
  envMarca?: string;
}

export type TipoAparelho = "celular" | "tablet" | "computador";

/** Lado de um lateral marcado à mão no Painel ADM (corrige o lado descoberto nas escalações). */
export interface LadoRow {
  id: string; // atletaId
  atletaId: number;
  lado: "E" | "D";
  em: string;
  por: string;
}

/** Um lateral numa escalação lida (ESPN ou API-Football). */
export interface EvidenciaLado {
  atletaId: number;
  clubeId: number;
  /** como a fonte descreveu: "Left Back · LB" (ESPN) ou "grid 2:1 de 4" (API-Football) */
  posicao: string;
  titular: boolean;
  /** API-Football: linha, coluna e tamanho da linha no desenho tático */
  grid?: [number, number, number];
}

/** A escalação de um jogo, lida para descobrir o lado dos laterais. */
export interface LadoJogoRow {
  id: string; // "espn:<evento>" | "apif:<jogo>"
  fonte: "espn" | "apifootball";
  temporada: number;
  /** rodada do Cartola (só quando o jogo é da temporada atual) */
  rodada: number | null;
  em: string;
  /** clubes do Cartola: mandante e visitante (null = clube fora da Série A atual) */
  clubes: [number | null, number | null];
  laterais: EvidenciaLado[];
  /** laterais da fonte sem par no Cartola (para o admin conferir) */
  semPar: string[];
  /** times da fonte que não casaram com nenhum clube do Cartola */
  timesSemPar?: string[];
  /** API-Football: camisas 2 e 6 nas pontas da defesa, para conferir qual ponta é a esquerda */
  camisas?: { c2esq: number; c2dir: number; c6esq: number; c6dir: number };
  /** jogo encerrado, mas sem escalação publicada ainda */
  vazio?: boolean;
  lidoEm: string;
}

/** Estado de cada fonte das escalações (lista de jogos, erros, temporada liberada). */
export interface FonteLadoRow {
  id: "espn" | "apifootball";
  /** temporada do Cartola a que este estado pertence */
  temporada: number;
  /** API-Football: temporada consultada (a mais recente que o plano libera) */
  temporadaApi?: number;
  /** temporadas que o plano recusou */
  negadas?: number[];
  ligasLidas?: number[];
  eventos: Array<{ id: string; em: string }>;
  listaEm: string | null;
  ultimaLeitura?: string;
  erro: string | null;
  bloqueadoAte: number;
  /** jogo → quantas vezes veio sem escalação */
  tentativas: Record<string, number>;
  /** API-Football: a busca em lote não trouxe escalações; lê jogo a jogo */
  semLote?: boolean;
}

/** Um aparelho (navegador) em que a pessoa entrou na conta. */
export interface AparelhoRow {
  id: string; // userId:aparelhoId
  userId: string;
  /** identificador aleatório guardado num cookie desse navegador */
  aparelhoId: string;
  /** ordem em que apareceu para esse usuário (1º, 2º, 3º aparelho…) */
  ordem: number;
  tipo: TipoAparelho;
  rotulo: string;
  so: string;
  navegador: string;
  modelo?: string;
  tela?: string;
  primeiroLogin: string;
  ultimoLogin: string;
  ultimoAcesso?: string;
  logins: number;
  /** cidades de onde entrou (mais recente primeiro, até 5) */
  locais: string[];
}

/** Cada vez que alguém entra na conta. */
/** Gol lançado à mão no Campinhos (posição de quem fez, de quem assistiu e forma do gol). */
export type GolRow = import("../engine/campinhos").GolLancado;
/** Time num jogo do Campinhos corrigido à mão: os gols automáticos dele deixam de valer (id = "matchId:clubeId"). */
export interface CampinhoManualRow {
  id: string;
  temporada: number;
  matchId: number;
  clubeId: number;
  por: string;
  criadoEm: string;
}
/** Partida criada à mão no Campinhos (jogo que falta ou está errado no Cartola). id = String(matchId), matchId negativo. */
export interface PartidaManualRow {
  id: string;
  matchId: number;
  temporada: number;
  rodada: number;
  casaId: number;
  foraId: number;
  golsCasa: number;
  golsFora: number;
  criadoEm: string;
  por: string;
}

export interface LoginRow {
  id: string;
  userId: string;
  em: string;
  aparelhoId: string;
  ordem: number;
  rotulo: string;
  tipo: TipoAparelho;
  /** primeira vez deste aparelho nesta conta */
  novo: boolean;
  /** aparelhos diferentes usados nos últimos 30 dias, contando este */
  aparelhos30d: number;
  local?: string;
  ip?: string;
  origem: "login" | "cadastro" | "senha";
}
export interface SessionRow {
  id: string; // sha256 do token
  userId: string;
  expiraEm: string;
}
export interface MediaRef {
  kind: "image" | "video";
  url: string;
}
export interface PostRow {
  id: string;
  userId: string;
  oficial: boolean;
  texto: string;
  /** posts antigos: uma mídia só */
  media?: MediaRef;
  /** carrossel: várias fotos/vídeos, na ordem escolhida */
  midias?: MediaRef[];
  poll?: { pergunta: string; opcoes: string[] };
  criadoEm: string;
}
export interface LikeRow {
  id: string; // postId:userId
  postId: string;
  userId: string;
}
export interface CommentRow {
  id: string;
  postId: string;
  userId: string;
  texto: string;
  criadoEm: string;
}
export interface VoteRow {
  id: string; // postId:userId
  postId: string;
  userId: string;
  option: number;
}
export interface StoryRow {
  id: string;
  userId: string;
  oficial: boolean;
  media: MediaRef;
  filtro: string;
  textos: Array<{ id: string; texto: string; x: number; y: number; cor: string; tamanho: number }>;
  criadoEm: string;
}
export interface AlertRow {
  id: string;
  tipo: "fechamento" | "lesao" | "desfalque" | "geral";
  titulo: string;
  mensagem: string;
  userId: string;
  criadoEm: string;
}
export interface OverrideRow {
  id: string; // temporada:rodada:atletaId
  temporada: number;
  rodada: number;
  atletaId: number;
  status: "titular" | "reserva" | "duvida" | "fora";
  userId: string;
  atualizadoEm: string;
}
export interface LineupRow {
  id: string;
  userId: string;
  nome: string;
  rodada: number;
  temporada: number;
  formation: string;
  profile: string;
  titulares: number[];
  captainId: number;
  reservas: Array<{ atletaId: number; posicaoId: number; luxo?: boolean }>;
  custo: number;
  xP: number;
  criadoEm: string;
}

/** Administrador adicionado pelo dono no Painel ADM (id = e-mail em minúsculas). */
export interface AdminExtraRow {
  id: string;
  email: string;
  /** id do dono que adicionou */
  por: string;
  criadoEm: string;
}
/** Acesso pago de um e-mail (id = e-mail em minúsculas). Vem da Cakto ou de uma cortesia do admin. */
export interface AssinaturaRow {
  id: string;
  email: string;
  /** ativa: em dia · cancelada: não renova, vale até validaAte · atrasada: renovação recusada · estornada: reembolso/chargeback */
  status: "ativa" | "cancelada" | "atrasada" | "estornada";
  /** acesso liberado até esta data (ISO) */
  validaAte: string;
  origem: "cakto" | "cortesia";
  produto?: string;
  pedido?: string;
  ultimoEvento?: string;
  atualizadoEm: string;
}
/** Aviso recebido da Cakto (só um resumo, sem dados pessoais além do e-mail). */
export interface EventoPagamentoRow {
  id: string;
  evento: string;
  email: string;
  produto: string;
  pedido: string;
  /** o que o Tropa fez com o aviso */
  resultado: string;
  /** campos que vieram no aviso (para conferir o formato) */
  campos: string[];
  recebidoEm: string;
}
/** Configuração da venda, editável no Painel ADM (id fixo "pagamento"). */
export interface ConfigPagamentoRow {
  id: string;
  /** bloqueia as páginas pagas para quem não tem acesso */
  ativo: boolean;
  /** link do checkout da Cakto */
  checkout: string;
  /** se preenchido, só avisos deste produto liberam acesso */
  produto: string;
  /** segredo do webhook colado no Painel ADM (nunca volta para o navegador) */
  segredo?: string;
  /** planos à venda (cada um com o seu checkout da Cakto); todos liberam o site */
  planos?: PlanoRow[];
  atualizadoEm: string;
}
/** Landing page editada no Painel ADM (id fixo "landing"). Lida também por scripts/landing.mjs. */
export interface ConfigLandingRow {
  id: string;
  /** t12 = texto, i3 = imagem, h2 = link, checkout = botões de assinar, whatsapp = camisa */
  campos: Record<string, string>;
  atualizadoEm: string;
  por: string;
}
export interface PlanoRow {
  id: string;
  nome: string;
  /** como aparece no site, ex.: "R$ 49,99/mês" */
  preco: string;
  descricao: string;
  checkout: string;
}

export const db = {
  users: new Collection<UserRow>("users", "users"),
  sessions: new Collection<SessionRow>("sessions"),
  posts: new Collection<PostRow>("posts", "community"),
  likes: new Collection<LikeRow>("likes", "community"),
  comments: new Collection<CommentRow>("comments", "community"),
  votes: new Collection<VoteRow>("votes", "community"),
  stories: new Collection<StoryRow>("stories", "community"),
  alerts: new Collection<AlertRow>("alerts", "alerts"),
  overrides: new Collection<OverrideRow>("overrides", "overrides"),
  lineups: new Collection<LineupRow>("lineups"),
  aparelhos: new Collection<AparelhoRow>("aparelhos"),
  lados: new Collection<LadoRow>("lados"),
  ladosJogos: new Collection<LadoJogoRow>("lados-jogos"),
  ladosFontes: new Collection<FonteLadoRow>("lados-fontes"),
  logins: new Collection<LoginRow>("logins", "users"),
  /** histórico de scouts por jogo (uma linha por rodada) — ver scoutStore.ts */
  scoutRodadas: new Collection<RodadaScoutRow>("scout-rodadas"),
  scoutAtletas: new Collection<AtletaScoutRow>("scout-atletas"),
  scoutTemporadas: new Collection<TemporadaScoutRow>("scout-temporadas"),
  syncLogs: new Collection<SyncLogRow>("sync-logs"),
  gols: new Collection<GolRow>("gols", "campinhos"),
  partidasManuais: new Collection<PartidaManualRow>("partidas-manuais", "campinhos"),
  campinhosManuais: new Collection<CampinhoManualRow>("campinhos-manuais", "campinhos"),
  assinaturas: new Collection<AssinaturaRow>("assinaturas", "assinaturas"),
  adminsExtras: new Collection<AdminExtraRow>("admins-extras", "users"),
  eventosPagamento: new Collection<EventoPagamentoRow>("eventos-pagamento", "assinaturas"),
  configPagamento: new Collection<ConfigPagamentoRow>("config-pagamento", "assinaturas"),
  configLanding: new Collection<ConfigLandingRow>("config-landing"),
};

export function newId(): string {
  return crypto.randomUUID();
}
