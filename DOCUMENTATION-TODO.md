# Documentation plan for oidc-spa v11

**Freeze the scope of the examples for this release and write the guides that help people adopt v11.** Keep the examples at the center of the website. Let real questions from users guide the next round of examples and articles.

The website lives in [`../www.oidc-spa.dev`](../www.oidc-spa.dev). See the [preview](https://www-preview.oidc-spa.dev/) and the [examples explorer](https://www-preview.oidc-spa.dev/examples).

## Where to pick this up

Start with one reader in mind. They have an existing React Router application, an existing API and a Keycloak realm. They want to protect one route and make one authenticated request. They have no intention of starting over with a todo app.

-   [ ] Write the shortest guide that gets this reader from their current application to a working integration. Use the [React Router Framework example](https://www-preview.oidc-spa.dev/examples/react-router-framework) as the reference.
-   [ ] Walk through the guide in an existing app. At each step, mark what the reader needs to add, what they can keep and what they can leave out of the example.
-   [ ] Turn questions that apply across frameworks into shared guides. Link to the relevant files in the explorer for framework-specific details.

Write this first guide before settling the entire navigation or building more documentation tooling.

## Why stop adding examples now?

Moving snippets into runnable examples was a good investment. Readers can try the login flow, inspect the code behind it, follow imports, hover over types and clone a working application. Consistent file layouts make it easier to carry knowledge from one framework to another. Keeping the implementation in one place also reduces the chance of a snippet drifting away from the working code.

There is a point of diminishing returns. Each new use case presents a concrete engineering problem with a satisfying finish line. Deciding what to teach, in what order and what to leave out is harder to finish. Useful engineering work can still postpone the release indefinitely.

Step-up authentication illustrates both sides. A real request exposed a limitation in how the SDK selected tokens. Fixing that limitation was worthwhile. Building, configuring and deploying a dedicated MFA application can happen independently of releasing v11.

| Work                                                         | Recommendation                                                                                           |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Reference integrations for the major frameworks              | Keep as the foundation.                                                                                  |
| React Router modes, prerendering and React Server Components | Keep. These show architectural differences that are hard to convey in isolated snippets.                 |
| Multiple APIs across six backend frameworks                  | Preserve the work. Finish review, IAM configuration and deployment separately from the release.          |
| Step-up authentication and further specialized examples      | Defer until after release. Consider whether a short guide using an existing example would suffice first. |

The implementation notes for both unfinished examples are in [TODO.md](TODO.md).

## What readers still need

The setup prompt helps someone start a new project. The explorer shows the finished integration. A developer adapting an existing application still has to infer which parts are essential and why they work.

Even [the instructions for coding agents](examples/AGENTS.md) currently send readers to the installed SDK source when the examples leave a question unanswered. The most valuable material to write down is the reasoning that currently lives in the maintainer's head.

### Questions the guides should answer

-   Which parts of the multi-provider `oidc.ts` can I delete if I only use Keycloak?
-   Why does initialization run so early? What does the plugin do that a React provider alone cannot do?
-   What should I render before `isOidcReady`? What changes with SSR or prerendering?
-   Why define an application user when I already have ID token claims?
-   Why does my code set a Bearer header when DPoP is enabled? Where does the interceptor take over?
-   When should my API validate a JWT locally or use introspection? What does it need to verify independently of the frontend?
-   What happens on reload, across tabs, after inactivity or when the refresh token expires? What if the identity provider session is still valid?
-   Which deployment choices affect redirect URIs, session restoration and visible redirects?

## Proposed release checklist

-   [ ] **Architecture and fit.** Explain who benefits from browser-based authentication, where the boundaries are between the browser, identity provider and API, and which trade-offs come with that model.
-   [ ] **Minimal integration.** Show how to add login, protect one route and call an existing API. Distinguish required setup from optional features and demo infrastructure.
-   [ ] **Identity provider configuration.** Cover Keycloak, Auth0 and Microsoft Entra ID, plus the requirements for other OIDC providers. Help readers move from demo credentials to their own client, redirect URIs, API audience, scopes and claims.
-   [ ] **Session management and security.** Explain the defaults, guarantees, limitations and deployment assumptions people adopt with the SDK. Cover restoration, renewal, automatic logout and backend authorization.
-   [ ] **Migration from v10.** Give existing users an ordered upgrade path with before-and-after code for breaking changes and a way to verify the result.

**Release when a new user can integrate v11 and an existing user can migrate without reading SDK internals.** The full outline below can grow incrementally. A comprehensive generated API reference can wait.

## Longer-term documentation structure

### 1. Examples

Keep the explorer as the home of runnable, framework-specific code. Use its direct file links to open the relevant implementation from each guide. Keep short snippets where they isolate a decision or show a minimal change. Avoid maintaining a second copy of a complete integration in prose.

### 2. Guides

Organize the guides around user decisions and tasks.

| Section            | Topics                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Getting started    | Is oidc-spa right for my application? How does it work? How do I add it to an existing app?                                     |
| Identity providers | Keycloak, Auth0, Microsoft Entra ID and other OIDC providers.                                                                   |
| Core concepts      | Early initialization, plugins, authentication state, the user object, protected routes, API calls and backend token validation. |
| Session management | Restoration, token renewal, inactivity, automatic logout and multiple tabs.                                                     |
| Security           | Security model and limitations, DPoP, token substitution, browser runtime freeze and Content Security Policy.                   |
| Advanced use cases | Multiple APIs, step-up authentication, server rendering, testing and mocking.                                                   |
| Migration          | Upgrading from oidc-spa v10 and migrating from keycloak-js.                                                                     |

### 3. API reference

Generate as much as practical from TypeScript declarations and JSDoc. A reader looking up `authorizationParams`, `sessionRestorationMethod` or `idleSessionLifetimeInSeconds` should be able to find the accepted values, defaults and consequences of changing them. Link back to a guide when the choice needs context.

## After release

Collect questions from GitHub, Discord and people integrating the library. Use recurring questions to decide what to explain next. Add another runnable example when seeing a distinct integration in action would teach something the existing examples and a focused guide cannot.
