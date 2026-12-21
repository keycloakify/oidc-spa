# Vue and Nuxt navigation follow-up

**Implemented.** Both examples use `enforceLogin(to, router)`. The [Nuxt example](examples/nuxt/app/plugins/auth.client.ts) registers a Vue Router guard in a client plugin. In testing, Back from login left Nuxt middleware pending and prevented subsequent `navigateTo()` calls from navigating.

While reviewing Nuxt’s original global auth middleware, you asked whether the React Router work on `enforceLogin` could also benefit Vue and Nuxt. In React Router, we used `await next()` to keep the pending destination available to loaders and actions, clean up after navigation, and handle Back from the identity provider without patching browser history.

The original discussion is preserved below.

---

Yes, I think there's an opportunity here. And Vue Router actually gives us something React Router doesn't provide as conveniently.

## 1. We cannot directly replicate the React Router approach

[Nuxt route middleware](https://nuxt.com/docs/4.x/directory-structure/app/middleware) receives `to` and `from`. There is no `next` argument.

Vue Router does have a `next` argument, but it has a completely different meaning. It tells the router to proceed. Awaiting it doesn't wait for subsequent guards to complete. Its use is also discouraged nowadays.

## 2. However, Vue Router has `afterEach`

Both Vue and Nuxt expose the router instance through `useRouter()`, and Vue Router provides these two hooks:

```ts
const unsubscribeAfterEach = router.afterEach((to, from, failure) => {
    cleanup();
});

const unsubscribeOnError = router.onError(() => {
    cleanup();
});
```

Interestingly, [`afterEach` also reports navigation failures](https://router.vuejs.org/guide/advanced/navigation-failures.html), including cancellations.

This gives us a much cleaner alternative to what we currently do in [src/vue/createUtils.ts](src/vue/createUtils.ts#L656), where we overwrite `history.pushState`, `history.replaceState` and subscribe to `popstate`.

We would still need to account for overlapping navigations and redirects, obviously.

## 3. Do we even need the temporary override?

This is where it gets interesting again.

Looking at our examples:

-   **Vue** fetches protected data in `onMounted`.
-   **Nuxt** fetches protected data through `await useFetch()` in the page's setup.

In both cases, Vue Router should already have committed the destination URL by the time the authenticated request happens. Nuxt can still display the previous page while waiting for the new page's asynchronous setup to complete.

However, Vue Router also supports [`beforeResolve`](https://router.vuejs.org/guide/advanced/navigation-guards.html#global-resolve-guards), which is specifically recommended for fetching data before confirming navigation.

Someone could legitimately write:

```ts
router.beforeEach(async to => {
    if (to.meta.requiresAuth) {
        await enforceLogin(to);
    }
});

router.beforeResolve(async to => {
    if (to.meta.requiresAdmin) {
        const oidc = await getOidc({ assert: "user logged in" });

        await oidc.getAccessToken({
            scopes: ["resource:admin-api"]
        });
    }
});
```

Here, our temporary override is genuinely useful.

## 4. What I would explore

I would consider slightly changing the signature to:

```ts
await enforceLogin(to, useRouter());
```

And in standalone Vue:

```ts
await enforceLogin(to, router);
```

We could accept a structurally typed `RouterLike` exposing only `afterEach` and `onError`, keeping `vue-router` entirely out of our dependencies.

Alternatively, we could investigate obtaining the router through Vue's injection mechanism internally, preserving the existing API. That would be more elegant from the consumer's perspective, although it introduces dependency considerations.

## 5. What about BFCache?

I would investigate this separately. Vue Router doesn't have React Router's `.pending` mechanism, but Nuxt has its loading indicator, which could potentially remain active after a BFCache restoration.

I'd want to reproduce that before introducing any workaround.

**My takeaway:** I think we can eliminate history monkey patching from the Vue adapter as well. Unlike TanStack Router, however, I wouldn't eliminate the temporary override itself. Vue Router has legitimate use cases for it and provides native lifecycle hooks that could let us manage it properly.
