import { Form, redirect, useNavigation, href } from "react-router";
import type { Route } from "./+types/danger-zone";
import { getOidc, fetchWithAuth } from "~/oidc";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
    const oidc = await getOidc({ assert: "user logged in" });
    const user = await oidc.getUser();

    if (!user.hasEidas2Acr) {
        // NOTE: User will need a passkey to obtain Eidas2.
        // We make them create one if they didn't already.
        if (!(await user.hasRegisteredPasskey())) {
            return redirect(href("/account"));
        }
        // Make user authenticate with their passkey.
        await oidc.startAuthorization({
            returnToUrl: request.url,
            authorizationParams: {
                claims: JSON.stringify({
                    id_token: { acr: { essential: true, values: ["eidas2"] } }
                })
            }
        });
    }
}

export async function clientAction() {
    const response = await fetchWithAuth("/api/express/todos", { method: "DELETE" });
    if (response.status === 403) {
        throw new Response("The access token does not confirm MFA.", { status: 403 });
    }
    if (!response.ok) throw response;
    return redirect("/todo-list-api");
}

export default function DangerZone() {
    const isSubmitting = useNavigation().formMethod === "POST";

    return (
        <Form method="post">
            <button className="button-danger" disabled={isSubmitting}>
                Delete all my todos
            </button>
        </Form>
    );
}
