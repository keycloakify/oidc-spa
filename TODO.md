# Example follow-ups

## Step-up authentication with MFA

-   [ ] Create `examples/step-up-authentication-mfa` from [React Router Framework](examples/react-router-framework). Keep the reference example unchanged.

Show how a signed-in user can perform everyday tasks and request stronger authentication
only for a sensitive operation. Anyone with a demo account should be able to try it.

-   Keep one todo page backed by Express. Remove tRPC, the admin page, the cross-user endpoints and their navigation.
-   Use `fetchWithAuth()` for listing and adding todos. Add a **Clear all my todos (requires 2FA)** button that uses `fetchWithEidas2Auth()` for `DELETE /api/express/todos`.
-   In `app/oidc.ts`, keep the two helpers side by side. The step-up helper requests its token like this.

    ```ts
    const accessToken = await oidc.getAccessToken({
        authorizationParams: {
            claims: JSON.stringify({
                id_token: { acr: { essential: true, values: ["eidas2"] } }
            })
        }
    });
    ```

-   Configure the demo provider to map `eidas2` to an MFA policy and include the achieved `acr` in the access token or introspection response. The name is provider-specific. An existing session may already satisfy the policy.
-   In `server/oidc.ts`, read `acr` from the validated access token claims. In the Express delete handler, return 403 unless `acr === "eidas2"`. Delete only the authenticated user's todos, using their `sub`.
-   Test the round trip through MFA. Make sure cancellation or `unmet_authentication_requirements` leaves the todos intact and doesn't start another redirect. Verify a direct delete with an ordinary token is rejected.
-   Use an SDK build that includes `claims` in the token cache key. The regression test is in `scripts/tests/auto-logout.test.mjs`. Version `11.0.0-rc.20` can reuse the ordinary token.
-   Focus the README and `app/routes/_index.tsx` on how to try step-up authentication and where the API enforces it. Link to the reference example for general setup.

## Multiple APIs

-   [ ] Review [examples/multiple-apis](examples/multiple-apis), including the client token requests and each framework's independent server-side validation.
-   [ ] Configure Keycloak, Auth0 and Microsoft Entra ID for the SPA and the six APIs. Match each API's scopes and audience to the example configuration.
-   [ ] Deploy to `https://multiple-apis.oidc-spa.dev` and verify that each API accepts its own token and rejects tokens intended for another API.
