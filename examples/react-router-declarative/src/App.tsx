import { Suspense, lazy } from "react";
import { Outlet, Route, Routes } from "react-router";
import { AppHeader } from "./components/AppHeader";
import { AutoLogoutWarningOverlay } from "./components/AutoLogoutWarningOverlay";
import { withLoginEnforced } from "./oidc";
import Home from "./pages/Home";
import InactivityLogout from "./pages/InactivityLogout";
import NotFound from "./pages/NotFound";

const LoginRequired = withLoginEnforced({
    component: () => <Outlet />,
    pendingComponent: () => null,
    errorComponent: ({ oidcInitializationError }) => (
        <p role="alert">Authentication failed: {oidcInitializationError.toString()}</p>
    )
});

const TodoListTrpc = lazy(() => import("./pages/TodoListTrpc"));
const TodoListApi = lazy(() => import("./pages/TodoListApi"));
const TodoListAdmin = lazy(() => import("./pages/TodoListAdmin"));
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
                        <Route element={<LoginRequired />}>
                            <Route path="todo-list-trpc" element={<TodoListTrpc />} />
                            <Route path="todo-list-api" element={<TodoListApi />} />
                            <Route path="todo-list-admin" element={<TodoListAdmin />} />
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
