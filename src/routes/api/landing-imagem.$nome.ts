import { createFileRoute } from "@tanstack/react-router";

/** GET /api/landing-imagem/<nome> — imagens enviadas pelo admin para a landing. */
export const Route = createFileRoute("/api/landing-imagem/$nome")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { lerImagem } = await import("../../server/landing");
        const img = lerImagem(params.nome);
        if (!img) return new Response("Não encontrada", { status: 404 });
        return new Response(new Uint8Array(img.bytes), { headers: { "Content-Type": img.tipo, "Cache-Control": "public, max-age=31536000, immutable" } });
      },
    },
  },
});
