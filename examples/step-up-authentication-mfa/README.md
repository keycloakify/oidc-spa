# Step-up authentication with MFA

This example extends the [React Router Framework example](../react-router-framework/README.md)
with **step-up authentication**. A regular sign-in lets you read and add todos. To delete
them all, you must also authenticate with a passkey or an authenticator app.

For local development and deployment, follow the reference example's instructions from
this directory. Use the Keycloak client in [`.env`](.env) for this demo.

## Try it

1. Open **Todos**, sign in if prompted, and add a todo.
2. Open **Danger Zone (Requires MFA)**. If you haven't set up a second factor, the app
   takes you to **Account**. Set up a passkey or an authenticator app, then follow the
   **Danger Zone** link in the confirmation message.
3. Complete the challenge if prompted. Keycloak can reuse a recent MFA session.
   Opening the page leaves your todos intact.
4. Choose **Delete all my todos** to clear your list and return to **Todos**.

## Follow the step-up request

Start with the [Danger Zone route](app/routes/_auth/danger-zone.tsx). Its `clientLoader`
uses two properties of the [user model](app/oidc.ts) to answer different questions.

-   **Has the user already authenticated at the required level?** `user.hasEidas2Acr`
    checks the ID token for `acr: "eidas2"`. If so, the page can render immediately.
-   **Can the user complete the challenge?** If the level is missing, the loader calls
    `await user.hasSecondFactor()`. This queries the Keycloak Account API on demand.
    A registered credential tells the app which screen to show next. It never grants access.

The example uses `oidc.startAuthorization()` for two purposes.

-   **Enrollment.** The [Account page](app/routes/_auth/account.tsx) sends Keycloak's
    `kc_action` parameter to register a passkey or configure an authenticator app.
    On return, it reads `authorizationResult` to show the outcome.
-   **Authentication.** The Danger Zone requests `eidas2` as an essential `acr` claim
    using the OpenID Connect `claims` parameter. Keycloak chooses the challenge and
    redirects back to the requested page.

## Enforce MFA in the API

A caller can skip the page and send `DELETE /api/todos` directly. The
[Express handler](server/handlers/todos.ts) therefore checks `acr` in the **access token**
[validated by `oidc-spa/server`](server/oidc.ts). A valid token without `acr: "eidas2"`
gets HTTP 403, even though the same token can read and add todos.

## Using your own Keycloak realm

`eidas2` is the ACR value chosen for this demo. Your identity provider defines what
that value guarantees. The name alone does not establish eIDAS compliance.

1. Follow the [reference setup](../react-router-framework/README.md) for the SPA and API.
   Set the issuer, client ID and expected API audience in [`.env`](.env).
2. Configure a [client-specific step-up flow](https://www.keycloak.org/docs/latest/server_admin/#_step-up-flow)
   that requires either **WebAuthn Authenticator** or **OTP Form** at level 2. Enable
   the **WebAuthn Register** and **Configure OTP** required actions for enrollment.
3. Map `eidas2` to level 2 and include the achieved `acr` in both the ID token and
   the access token.
4. For the credential lookup, the access token also needs the `account` audience and
   the `view-profile` or `manage-account` role on that client.

Credentials belong to the realm. If other clients use Keycloak's default browser flow,
registering an authenticator app can also trigger OTP prompts on their password sign-ins.
