type Params = {
    urlish: string;
    rootUrl_fullyQualified: string;
} & (
    | {
          doAssertNoQueryParams: true;
          doOutputWithTrailingSlash: boolean;
      }
    | {
          doAssertNoQueryParams: false;
      }
);

export function toFullyQualifiedUrl(params: Params): string {
    let url: string;

    if (isAbsoluteUrl(params.urlish)) {
        url = params.urlish;
    } else {
        let path = params.urlish;

        if (!path.startsWith("/")) {
            path = `/${path}`;
        }

        let rootUrl = params.rootUrl_fullyQualified;

        if (rootUrl.endsWith("/")) {
            rootUrl = rootUrl.slice(0, -1);
        }

        url = `${rootUrl}${path}`;
    }

    {
        const urlObj = new URL(url);

        urlObj.pathname = urlObj.pathname
            // Make sure there is no double slash like in `https://example.com//foo//bar`
            .replace(/\/\//g, "/");

        url = urlObj.href;
    }

    if (params.doAssertNoQueryParams) {
        // Check if the URL has query parameters.
        // Note: `searchParams.size` can be `undefined` in some runtime environments.
        // See https://github.com/keycloakify/oidc-spa/issues/63#issue-3080503083
        if (new URL(url).searchParams.size) {
            throw new Error(`The ${params.urlish} URL should not have query parameters`);
        }

        if (params.doOutputWithTrailingSlash) {
            if (!url.endsWith("/")) {
                url = `${url}/`;
            }
        } else {
            if (url.endsWith("/")) {
                url = url.slice(0, -1);
            }
        }
    }

    return url;
}

function isAbsoluteUrl(urlish: string): boolean {
    // "://" alone isn't enough: a root-relative URL can carry it in its query or fragment,
    // like `/products?ref=https://example.com`. An absolute URL starts with a scheme.
    return urlish.includes("://") && /^\s*[a-zA-Z][a-zA-Z\d+.-]*:/.test(urlish);
}
