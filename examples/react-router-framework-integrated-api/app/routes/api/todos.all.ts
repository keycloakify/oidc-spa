import { getUser_request } from "~/.server/oidc";
import { getTodosStore } from "~/.server/data/todos";
export async function loader({ request }: { request: Request }) {
    const user = await getUser_request(request);
    if (!user.isAdmin) throw new Response(null, { status: 403 });
    return Response.json(await getTodosStore().readAllTodos(), {
        headers: { "Cache-Control": "no-store" }
    });
}
