# Auto-logout during playback

A user can watch a movie for an hour without touching the keyboard or mouse. The app knows
when playback is active. It should be able to tell oidc-spa directly, without waiting for the
warning and resetting the countdown in an effect. See the [original use case](https://github.com/garronej/watch-with-my-girl/blob/main/src/components/Room.tsx).

## 1. Review the public contract

-   [x] Keep automatic activity tracking enabled, including when no overlay is mounted.
        [The current tracker](src/tools/getPrUserInteraction.ts) listens for `mousemove`, `keydown`,
        `touchstart` and `touchend`.
-   [x] Choose a single `configureAutoLogout()` call on the logged-in client. The app reports
        changes through a setter and receives warning updates through an optional callback.
        No public EVT dependency, property descriptor overrides or polling of a consumer-owned ref.
-   [ ] Confirm the proposed lifecycle below before implementing it.

```ts
configureAutoLogout: (params: {
    /** Defaults to 30 seconds. */
    warnUserSecondsBeforeAutoLogout?: number;
    /** Evaluated at automatic logout. Defaults to the app's home URL. */
    returnToUrl?: string | (() => string);
    onStateChange?: (state: AutoLogoutState) => void;
}) => {
    setAssumeUserActive: (assumeUserActive: boolean) => void;
    unsubscribe: () => void;
};
```

The [framework-agnostic Vue example](examples/framework-agnostic/src/components/AutoLogoutWarningOverlay.vue)
illustrates how an app with its own reactive state could use the imperative API.

```ts
if (oidc.isUserLoggedIn) {
    const { setAssumeUserActive, unsubscribe } = oidc.configureAutoLogout({
        warnUserSecondsBeforeAutoLogout: 30,
        returnToUrl: () =>
            router.resolve({
                path: "/inactivity-logout",
                query: { return_url: location.href }
            }).fullPath,
        onStateChange: state => {
            autoLogoutState.value = state;
        }
    });

    watch(isWatching, setAssumeUserActive, { immediate: true });
    onUnmounted(unsubscribe);
}
```

Proposed lifecycle for review

-   One configuration owner per OIDC instance. A new call replaces the previous configuration.
    A stale setter or cleanup must not affect its replacement.
-   Unsubscribing stops notifications and releases any active assumption. Decide whether to
    restore the default threshold and destination as well, so we don't retain a stale router closure.
-   Reconfiguring or reporting the same boolean twice must never extend the inactivity period.

## 2. Implement core and client

-   [ ] Replace `setAutoLogoutParams` and `subscribeToAutoLogoutState` in [core types](src/core/types.ts),
        [createOidc](src/core/createOidc.ts) and [createMockOidc](src/core/createMockOidc.ts).
        Verify the public surface in `src/client`.
-   [ ] Remove `resetAutoLogoutCountdown` from `AutoLogoutState`. Keep the discriminated union
        with `shouldDisplayWarning` and, while visible, `secondsLeftBeforeAutoLogout`.
-   [ ] Starting playback dismisses a visible warning immediately. While active, prevent inactivity
        logout across tabs sharing the session. Stopping playback starts a full, fresh inactivity period.
        Reuse [the activity tracker](src/core/evtIsUserActive.ts). A second tab must also stay active
        if opened midway through playback, and closing the playback tab must not keep it alive forever.
-   [ ] Extend [the auto-logout tests](scripts/tests/auto-logout.test.mjs). Cover the transitions
        above, cleanup during playback, reconfiguration, and normal logout without an overlay.
        Preserve the shared countdown across instances with different scopes. Run `yarn test:auto-logout`.

## 3. Implement React and review together

```tsx
const autoLogoutState = useAutoLogout({
    warnUserSecondsBeforeAutoLogout: 30,
    returnToUrl: () => "/inactivity-logout",
    assumeUserActive: isWatching
});
```

-   [ ] Update [useAutoLogout](src/react/createUtils.ts) and [its public type](src/react/types.ts).
        Expose a reactive boolean prop, defaulting to false. Keep the explicit parameter type and
        adapt the type-level assertion to compare the options shared with core.
-   [ ] Verify initial playback, prop changes, unmount and remount. An inline `returnToUrl` getter
        can change identity on every countdown tick. Ensure this cannot restart the timer or briefly
        release assumed activity. Evaluate the latest getter at logout.
-   [ ] Review the core and React diff together before propagating it.

## 4. Align the other adapters

-   [ ] Mirror React in `src/tanstack-start-react`. Keep the implementations aligned without
        extracting shared machinery.
-   [ ] Adapt `src/tanstack-start-solid`, `src/vue` and `src/angular` using each framework's
        native reactivity. Verify updates after setup and cleanup on destruction, including Angular's
        imperative OIDC proxy. Update type assertions, test doubles and adapter tests.
-   [ ] Update the `keycloak.oidc` JSDoc in [Keycloak.ts](src/keycloak-js/Keycloak.ts).
        Keep the Keycloak-compatible surface unchanged.

## 5. Update examples and verify

-   [ ] Migrate direct consumers in `examples/framework-agnostic` and `examples/keycloak-js`.
        Update the remaining overlays, READMEs and home pages. Keep playback-specific code out of
        examples that don't have a player.
-   [ ] Remove redundant “Stay signed in” buttons. Explain that moving the mouse, pressing a key
        or touching the screen dismisses the warning. Verify keyboard and touch behavior in a browser.
-   [ ] Test playback longer than the idle timeout with two tabs. Pause without local input
        and verify that the warning appears only after the new inactivity period reaches its threshold.
-   [ ] Run the library build, relevant adapter tests and example checks. Search for references
        to the three retired APIs in source, tests and examples.
