import { createFileRoute } from "@tanstack/react-router";

/** POST /api/landing-imagem — o admin envia uma imagem nova para a landing (corpo = o arquivo). */
export const Route = createFileRoute("/api/landing-imagem")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { userFromRequest, isAdmin } = await import("../../server/auth");
        const u = userFromRequest(request);
        if (!u || !isAdmin(u)) return Response.json({ error: "Só administradores." }, { status: 403 });
        const { guardarImagem, MAX_IMAGEM } = await import("../../server/landing");
        const tam = Number(request.headers.get("content-length") ?? 0);
        if (tam > MAX_IMAGEM) return Response.json({ error: "Imagem grande demais (máx. 5 MB)." }, { status: 413 });
        try {
          const bytes = Buffer.from(await request.arrayBuffer());
          const url = guardarImagem(bytes, (request.headers.get("content-type") ?? "").split(";")[0].trim());
          return Response.json({ url });
        } catch (e) {
          return Response.json({ error: e instanceof Error ? e.message : "Falha ao guardar a imagem." }, { status: 400 });
        }
      },
    },
  },
});
