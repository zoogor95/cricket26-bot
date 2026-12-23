import { serveImage } from "./images.ts";

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url), image = pathname.match(/^\/i\/(\d{1,16})$/);
    if (image && request.method === "GET") return serveImage(env.DB, Number(image[1]));
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
