import { problem, route } from "./routes.ts";
import type { Env } from "./routes.ts";

export { Village } from "./village.ts";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (error) {
      console.log(
        JSON.stringify({
          level: "error",
          event: "unhandled",
          name: error instanceof Error ? error.name : "unknown",
        }),
      );
      return problem(500, "server_error", "Something went wrong on our side. Please try again.");
    }
  },
};
