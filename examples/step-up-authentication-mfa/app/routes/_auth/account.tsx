import { Link, useLoaderData } from "react-router";
import { createKeycloakUtils } from "oidc-spa/keycloak-utils";
import { getOidc, useOidc } from "~/oidc";

export async function clientLoader() {
    const oidc = await getOidc({ assert: "user logged in" });
    const user = await oidc.getUser();

    const hasRegisteredPasskey = await user.hasRegisteredPasskey();

    return { hasRegisteredPasskey };
}

export default function AccountPage() {
    const { hasRegisteredPasskey } = useLoaderData<typeof clientLoader>();

    const { user, issuerUri, clientId, validRedirectUri, startAuthorization, authorizationResult } =
        useOidc({ assert: "user logged in" });

    const keycloakUtils = createKeycloakUtils({ issuerUri });

    const kcAccountUrl = keycloakUtils.getAccountUrl({ clientId, validRedirectUri });

    return (
        <>
            <h1>Account</h1>
            <p>Your profile and account settings.</p>
            {!hasRegisteredPasskey && (
                <div className="passkey-alert">
                    <p role="alert">Register a passkey to access the Danger Zone.</p>
                    <button
                        type="button"
                        className="button-primary"
                        onClick={() =>
                            startAuthorization({
                                authorizationParams: { kc_action: "webauthn-register" }
                            })
                        }
                    >
                        Configure a passkey
                    </button>
                </div>
            )}

            {hasRegisteredPasskey &&
                authorizationResult?.authorizationParams.kc_action === "webauthn-register" &&
                authorizationResult.response.kc_action_status === "success" && (
                    <p className="passkey-alert" role="status">
                        You can now access the <Link to="/danger-zone">Danger Zone</Link>.
                    </p>
                )}
            <dl>
                <dt>Name</dt>
                <dd>{user.displayName}</dd>
                {user.email && (
                    <>
                        <dt>Email</dt>
                        <dd>{user.email}</dd>
                    </>
                )}
            </dl>
            <div className="actions">
                <button
                    type="button"
                    onClick={() =>
                        startAuthorization({
                            authorizationParams: { kc_action: "UPDATE_PASSWORD" }
                        })
                    }
                >
                    Change password
                </button>
                <button
                    type="button"
                    onClick={() =>
                        startAuthorization({
                            authorizationParams: { kc_action: "UPDATE_PROFILE" }
                        })
                    }
                >
                    Update profile
                </button>
                {hasRegisteredPasskey && (
                    <a
                        className="button"
                        href={(() => {
                            const url = new URL(kcAccountUrl);
                            url.pathname += "/account-security/signing-in";

                            return url.href;
                        })()}
                        target="_blank"
                        rel="noreferrer"
                    >
                        Manage Passkeys
                    </a>
                )}
                <button
                    type="button"
                    onClick={() =>
                        startAuthorization({
                            authorizationParams: { kc_action: "delete_account" }
                        })
                    }
                    className="button-danger"
                >
                    Delete account
                </button>
            </div>
            {authorizationResult?.authorizationParams.kc_action && (
                <p role="status">
                    Result for {authorizationResult.authorizationParams.kc_action}:{" "}
                    {authorizationResult.response.kc_action_status}
                </p>
            )}
            <p>
                <a href={kcAccountUrl} target="_blank" rel="noreferrer">
                    Open the Keycloak account console
                </a>
            </p>
        </>
    );
}
