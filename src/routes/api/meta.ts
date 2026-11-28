import { createFileRoute } from "@tanstack/react-router";

/**
 * GET /api/meta — só o resumo da rodada (rodada, mercado, fechamento, fonte, atualizado em) para
 * a barra do topo. Evita baixar a análise inteira (~1,4 MB) em páginas que não usam atletas.
 */
export const Route = createFileRoute("/api/meta")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { loadAnalysis } = await import("../../server/season");
          const { analysis, meta } = await loadAnalysis();
          return Response.json({ meta, updatedAt: analysis.updatedAt }, { headers: { "Cache-Control": "no-cache" } });
        } catch (e) {
          return Response.json({ error: e instanceof Error ? e.message : "Falha ao ler a rodada" }, { status: 503 });
        }
      },
    },
  },
});
