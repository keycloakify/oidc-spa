# One SPA, six protected APIs

Sign in once, then switch between six APIs for the same todo list. Each API checks that the access token was issued for its own audience. For example, a token for Express alone gets a `401` from NestJS.

This example extends [React Router Framework](../react-router-framework/README.md). See that example for the general setup, login flow, storage and deployment instructions.

## Try it before configuring the APIs

```sh
npm install
VITE_OIDC_PROVIDER=mock npm run dev
```

Open [app.localhost:3000](http://app.localhost:3000), add a todo in Express, then switch to Koa and back. The APIs share the same todo store for a given user ID. Mock mode uses a fixed user and skips token validation. Use it only for local development.

## Follow a request

1. The [Express page](app/routes/_auth/todo-list-express.tsx) calls `fetchWithAuth_express("/api/express/todos")` in its loader and action.
2. In [app/oidc.ts](app/oidc.ts), `fetchWithAuth_express` asks `oidc.getAccessToken()` for an Express token and attaches it to the request. The SDK manages the token sets separately.
3. The [Express handler](server/handlers/todos-express/index.ts) calls [getUser_express](server/handlers/todos-express/oidc.ts) before reading the todos. Each API has its own `oidc.ts` with its expected audience and request validation.

| Page                                              | API                  | Handler                                            | Token validation                                 |
| ------------------------------------------------- | -------------------- | -------------------------------------------------- | ------------------------------------------------ |
| [Express](app/routes/_auth/todo-list-express.tsx) | `/api/express/todos` | [index.ts](server/handlers/todos-express/index.ts) | [oidc.ts](server/handlers/todos-express/oidc.ts) |
| [Koa](app/routes/_auth/todo-list-koa.tsx)         | `/api/koa/todos`     | [index.ts](server/handlers/todos-koa/index.ts)     | [oidc.ts](server/handlers/todos-koa/oidc.ts)     |
| [Fastify](app/routes/_auth/todo-list-fastify.tsx) | `/api/fastify/todos` | [index.ts](server/handlers/todos-fastify/index.ts) | [oidc.ts](server/handlers/todos-fastify/oidc.ts) |
| [Hono](app/routes/_auth/todo-list-hono.tsx)       | `/api/hono/todos`    | [index.ts](server/handlers/todos-hono/index.ts)    | [oidc.ts](server/handlers/todos-hono/oidc.ts)    |
| [NestJS](app/routes/_auth/todo-list-nestjs.tsx)   | `/api/nestjs/todos`  | [index.ts](server/handlers/todos-nestjs/index.ts)  | [oidc.ts](server/handlers/todos-nestjs/oidc.ts)  |
| [tRPC](app/routes/_auth/todo-list-trpc.tsx)       | `/api/tRPC`          | [index.ts](server/handlers/todos-trpc/index.ts)    | [oidc.ts](server/handlers/todos-trpc/oidc.ts)    |

The REST endpoints support `GET` and `POST`. The tRPC client passes `fetchWithAuth_tRPC` to `httpBatchLink` for the `todos.list` query and `todos.add` mutation.

## Request a token for one API

Select a provider in [`.env`](.env) and run `npm run dev` once the six resources are configured. The example assumes one public SPA client named `myapp`. Auth0 and Entra ID assign their own client IDs.

For Express, the three providers use the following conventions. For the other APIs, replace `express` with `koa`, `fastify`, `hono`, `nestjs` or `trpc`.

| Provider           | Argument to `oidc.getAccessToken()`                                              | Expected `aud`                          |
| ------------------ | -------------------------------------------------------------------------------- | --------------------------------------- |
| Keycloak           | `{ scopes: ["resource:todo-api-express"] }`                                      | `todo-api-express`                      |
| Auth0              | `{ authorizationParams: { audience: "https://oidc-spa.dev/todo-api-express" } }` | `https://oidc-spa.dev/todo-api-express` |
| Microsoft Entra ID | `{ scopes: ["profile", "api://todo-api-express/access_as_user"] }`               | Express API's Application (client) ID   |

-   **Keycloak** uses an optional client scope per API. Its audience mapper adds the corresponding resource to `aud` only when requested.
-   **Auth0** uses the API identifier as the audience. Set each `VITE_AUTH0_*_API_IDENTIFIER` to the corresponding API identifier.
-   **Microsoft Entra ID** uses a delegated `access_as_user` scope under each API's App ID URI. Set each `ENTRA_*_API_CLIENT_ID` in the server environment to the corresponding API registration's GUID. The server checks both the v2 token audience and the delegated scope in `scp`. We request `profile` so all six APIs can use the same [Entra object ID](https://learn.microsoft.com/en-us/entra/identity-platform/access-token-claims-reference) (`oid`) for the user within this tenant. The subject (`sub`) can differ between APIs.
