import { Outlet } from "react-router";
import type { Route } from "./+types/layout";
import { enforceLogin } from "~/oidc";

export const clientMiddleware: Route.ClientMiddlewareFunction[] = [enforceLogin];

export default function ProtectedLayout() {
    return <Outlet />;
}
