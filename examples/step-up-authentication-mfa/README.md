# Step-up authentication with MFA

This example builds on [React Router Framework](../react-router-framework/README.md).
A regular sign-in lets you read and add todos. Opening **Danger Zone (Requires MFA)**
asks Keycloak for a stronger authentication level before you can delete your todos.

## Try it

1. Sign in with GitHub. If you haven't set up a second factor yet, open **Account**
   and choose **Set up a passkey** or **Set up an authenticator app**.
2. Open **Todos** and add a todo.
3. Open **Danger Zone (Requires MFA)**. Use your passkey or enter a code from your authenticator app.
   If your session already meets the requirement, Keycloak can skip the prompt.
4. Choose **Delete all my todos**. Only this button sends the delete request.
   You return to your empty list. To test cancellation, go back from the MFA prompt
   instead and check that your todos are still there.

For local startup and deployment, see the [reference README](../react-router-framework/README.md)
and [live React Router Framework example](https://react-router-framework.oidc-spa.dev/).

## Where MFA is enforced

-   The [Danger Zone route](app/routes/_auth/danger-zone.tsx) checks the ID token in
    `clientLoader`. If `acr` is missing or differs from `eidas2`, the route sends users without
    a second factor to **Account** for setup. Otherwise it calls `oidc.startAuthorization()`
    with an essential `acr` claim to request MFA.
-   [Express](server/handlers/todos-express.ts) independently checks the **access token**
    [validated by oidc-spa/server](server/oidc.ts). A valid ordinary token can read and
    add todos, but receives HTTP 403 on `DELETE /api/express/todos`. With
    `acr: "eidas2"`, the API clears only the list belonging to the token's `sub`.

## Keycloak setup

`eidas2` is the name this example uses for a Keycloak authentication level. The realm
must enforce MFA at that level for the example to work.

1. Set the issuer, public client ID and API audience in [`.env`](.env). For local
   development, register `http://app.localhost:3000/` as the SPA redirect URI and
   `http://app.localhost:3000` as a web origin. In production, hosting the SPA and
   Keycloak on the same site helps avoid redirects during session restoration.
2. Register the API as a client. Add an audience mapper for that client to a default
   client scope of the SPA so the access token includes the expected API audience.
3. Configure a [Keycloak step-up flow](https://www.keycloak.org/docs/latest/server_admin/#_step-up-flow)
   for this client that requires either **WebAuthn Authenticator** or **OTP Form** at level 2.
   Enable the **WebAuthn Register** and **Configure OTP** required actions for enrollment.
4. Map `eidas2` to level 2 in the client's ACR to LoA mapping. Make sure the
   `acr` mapper includes the achieved level in both the ID token and the access token.
5. The [user model](app/oidc.ts) reads registered WebAuthn and OTP credentials
   from the Keycloak Account API. The access token needs the `account` audience and
   the `view-profile` or `manage-account` role on that client.
