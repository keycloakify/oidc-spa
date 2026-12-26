import { Suspense, lazy } from "react";
import { Route, Routes } from "react-router";
import { AppHeader } from "./components/AppHeader";
import { AutoLogoutWarningOverlay } from "./components/AutoLogoutWarningOverlay";
import { withLoginEnforced } from "./oidc";
import Home from "./pages/Home";
import InactivityLogout from "./pages/InactivityLogout";
import NotFound from "./pages/NotFound";

const TodoList = withLoginEnforced({ component: lazy(() => import("./pages/TodoList")) });

export function App() {
    return (
        <>
            <AppHeader />
            <main>
                <Suspense>
                    <Routes>
                        <Route index element={<Home />} />
                        <Route path="inactivity-logout" element={<InactivityLogout />} />
                        <Route path="todo-list" element={<TodoList />} />
                        <Route path="*" element={<NotFound />} />
                    </Routes>
                </Suspense>
            </main>
            <AutoLogoutWarningOverlay />
        </>
    );
}
