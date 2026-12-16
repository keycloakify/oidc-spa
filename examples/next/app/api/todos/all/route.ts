import { getUser_next } from "@/lib/server/oidc";
import { getTodosStore } from "@/lib/server/data/todos";

export async function GET(req: Request) {
    const user = await getUser_next(req);
    if (user instanceof Response) return user;
    if (!user.isAdmin) return new Response(null, { status: 403 });
    return Response.json(await getTodosStore().readAllTodos(), {
        headers: { "Cache-Control": "no-store" }
    });
}
