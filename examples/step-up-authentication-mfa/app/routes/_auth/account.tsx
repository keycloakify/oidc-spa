import { Link, useLoaderData, href } from "react-router";
import { createKeycloakUtils } from "oidc-spa/keycloak-utils";
import { getOidc, useOidc } from "~/oidc";

export async function clientLoader() {
    const oidc = await getOidc({ assert: "user logged in" });
    const user = await oidc.getUser();

    const hasSecondFactor = await user.hasSecondFactor();

    return { hasSecondFactor };
}

export default function AccountPage() {
    const { hasSecondFactor } = useLoaderData<typeof clientLoader>();

    const { user, issuerUri, clientId, startAuthorization, authorizationResult } = useOidc({
        assert: "user logged in"
    });

    const is2FASetupSuccess = (() => {
        const kc_action = authorizationResult?.authorizationParams["kc_action"];
        const kc_action_status = authorizationResult?.response["kc_action_status"];

        return (
            (kc_action === "webauthn-register" || kc_action === "CONFIGURE_TOTP") &&
            kc_action_status === "success"
        );
    })();

    return (
        <>
            <h1>Account</h1>
            <p>Your profile and account settings.</p>
            {!hasSecondFactor && (
                <div className="mfa-alert">
                    <p role="alert">Set up a second authentication factor to access the Danger Zone.</p>
                    <div className="actions">
                        <button
                            type="button"
                            className="button-primary"
                            onClick={() =>
                                startAuthorization({
                                    authorizationParams: { kc_action: "webauthn-register" }
                                })
                            }
                        >
                            Set up a passkey
                        </button>
                        <button
                            type="button"
                            className="button-primary"
                            onClick={() =>
                                startAuthorization({
                                    authorizationParams: { kc_action: "CONFIGURE_TOTP" }
                                })
                            }
                        >
                            Set up an authenticator app
                        </button>
                    </div>
                </div>
            )}
            {is2FASetupSuccess && (
                <p className="mfa-alert" role="status">
                    Two-factor authentication is enabled. You can now access the{" "}
                    <Link to="/danger-zone">Danger Zone</Link>.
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
                {hasSecondFactor && (
                    <a
                        className="button"
                        href={(() => {
                            const keycloakUtils = createKeycloakUtils({ issuerUri });

                            const kcAccountUrl = keycloakUtils.getAccountUrl({
                                clientId,
                                // NOTE: This is so that, the link in the account console
                                // "back to myapp" returns to the account page.
                                // For this to work, you need to add the url of this page to the list
                                // of Valid Redirect URI.
                                validRedirectUri: href("/account")
                            });

                            const url = new URL(kcAccountUrl);
                            url.pathname += "/account-security/signing-in";

                            // This is a custom param of our keycloakify account theme.
                            url.searchParams.set("color-scheme", "dark");

                            return url.href;
                        })()}
                    >
                        Manage two-factor authentication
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
        </>
    );
}
