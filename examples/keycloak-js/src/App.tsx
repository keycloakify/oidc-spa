import { Suspense, lazy, useEffect, useRef } from "react";
import { Outlet, Route, Routes } from "react-router";
import { AppHeader } from "./components/AppHeader";
import { AutoLogoutWarningOverlay } from "./components/AutoLogoutWarningOverlay";
import { keycloak } from "./keycloak";
import Home from "./pages/Home";
import InactivityLogout from "./pages/InactivityLogout";
import NotFound from "./pages/NotFound";

function ProtectedRoute() {
    // React Strict Mode runs the effect twice in development. Start only one redirect.
    const loginStarted = useRef(false);

    useEffect(() => {
        if (keycloak.authenticated || loginStarted.current) return;
        loginStarted.current = true;

        // oidc-spa specific. Back from Keycloak should skip this protected URL
        // and return to the last public page instead of triggering login again.
        keycloak.login({ doesCurrentHrefEnforceLogin: true });
    }, []);

    return keycloak.authenticated ? <Outlet /> : null;
}

const TodoList = lazy(() => import("./pages/TodoList"));
const Account = lazy(() => import("./pages/Account"));

export function App() {
    return (
        <>
            <AppHeader />
            <main>
                <Suspense>
                    <Routes>
                        <Route index element={<Home />} />
                        <Route path="inactivity-logout" element={<InactivityLogout />} />
                        <Route element={<ProtectedRoute />}>
                            <Route path="todo-list" element={<TodoList />} />
                            <Route path="account" element={<Account />} />
                        </Route>
                        <Route path="*" element={<NotFound />} />
                    </Routes>
                </Suspense>
            </main>
            <AutoLogoutWarningOverlay />
        </>
    );
}
