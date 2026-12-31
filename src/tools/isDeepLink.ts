export function getIsDeepLink(params: { fullyQualifiedUrl: string; relativeTo_fullyQualified: string }) {
    const { fullyQualifiedUrl, relativeTo_fullyQualified } = params;

    const target = new URL(fullyQualifiedUrl);
    const relativeTo = new URL(relativeTo_fullyQualified);

    if (target.origin !== relativeTo.origin) {
        return false;
    }

    // NOTE: On the pathname, not on the whole url: "/dashboard?foo=bar" is under "/dashboard/".
    const withTrailingSlash = (pathname: string) => (pathname.endsWith("/") ? pathname : `${pathname}/`);

    return withTrailingSlash(target.pathname).startsWith(withTrailingSlash(relativeTo.pathname));
}
