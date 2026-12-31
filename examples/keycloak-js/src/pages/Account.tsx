import { keycloak } from "~/keycloak";

export default function AccountPage() {
    const user = keycloak.tokenParsed!;

    return (
        <>
            <h1>Account</h1>
            <p>Your profile and account settings.</p>
            <dl>
                <dt>Name</dt>
                <dd>{user.name ?? user.preferred_username}</dd>
                {user.email && (
                    <>
                        <dt>Email</dt>
                        <dd>{user.email}</dd>
                    </>
                )}
            </dl>
            <button type="button" onClick={() => keycloak.accountManagement()}>
                Open the Keycloak account console
            </button>
        </>
    );
}
