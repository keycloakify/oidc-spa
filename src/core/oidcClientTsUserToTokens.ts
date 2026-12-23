import type { User as OidcClientTsUser } from "../vendor/frontend/oidc-client-ts";
import { assert } from "../tools/tsafe/assert";
import { id } from "../tools/tsafe/id";
import { readExpirationTimeInJwt } from "../tools/readExpirationTimeInJwt";
import { decodeJwt } from "../tools/decodeJwt";
import type { OidcTokens, IdTokenClaims } from "./types";
import { INFINITY_TIME } from "../tools/INFINITY_TIME";
import type { Exports_DPoP, Exports_tokenSubstitution } from "./createOidc";
import { createGetAppServerDateNow } from "../tools/createGetAppServerDateNow";

export function createOidcClientTsUserToTokens(params: {
    configId: string;
    exports_DPoP: Pick<Exports_DPoP, "isEnforced" | "registerAccessTokenForDPoP"> | undefined;
    exports_tokenSubstitution: Pick<Exports_tokenSubstitution, "getTokensPlaceholders"> | undefined;
    validRedirectUri: string;
    log: typeof console.log | undefined;
}) {
    const { configId, exports_DPoP, exports_tokenSubstitution, validRedirectUri, log } = params;

    let isFirstCall_next = true;

    async function oidcClientTsUserToTokens(params: {
        oidcClientTsUser: OidcClientTsUser;
        currentGetServerDateNow: (() => number) | undefined;
    }): Promise<OidcTokens> {
        const isFirstCall = isFirstCall_next;

        isFirstCall_next = false;

        const { oidcClientTsUser, currentGetServerDateNow } = params;

        const accessToken = oidcClientTsUser.access_token;

        const { isAccessTokenDPoPBound, isRefreshTokenDPoPBound } = (() => {
            if (exports_DPoP === undefined) {
                return { isAccessTokenDPoPBound: false, isRefreshTokenDPoPBound: false };
            }

            const { token_type } = oidcClientTsUser;

            switch (typeof token_type === "string" ? token_type.toLowerCase() : undefined) {
                case "dpop":
                    return { isAccessTokenDPoPBound: true, isRefreshTokenDPoPBound: true };
                case "bearer": {
                    if (exports_DPoP.isEnforced) {
                        throw new Error(
                            "oidc-spa: DPoP is enforced but the IdP issued a Bearer access token."
                        );
                    }

                    log?.("The IdP issued a Bearer access token despite the DPoP proof.");

                    // The IdP may have ignored the proof or bound only the refresh token
                    // (RFC 9449, section 5). Keep sending proofs on renewal in either case.
                    return { isAccessTokenDPoPBound: false, isRefreshTokenDPoPBound: undefined };
                }
                default:
                    throw new Error(
                        'oidc-spa: Expected token_type "DPoP" or "Bearer" in the token response.'
                    );
            }
        })();

        const refreshToken = oidcClientTsUser.refresh_token;

        const idToken = oidcClientTsUser.id_token;

        assert(idToken !== undefined, "No id token provided by the oidc server");

        const idTokenClaims = decodeJwt<IdTokenClaims>(idToken);

        if (isFirstCall) {
            log?.([`Decoded ID token`, JSON.stringify(idTokenClaims, null, 2)].join(""));
        }

        const token_iat = (() => {
            let iat: number | undefined;

            if (oidcClientTsUser.__oidc_spa_tokenResponse["id_token"] === undefined) {
                try {
                    iat = toNumber(decodeJwt(accessToken).iat);
                } catch {
                    return undefined;
                }
            } else {
                try {
                    iat = toNumber(idTokenClaims.iat);
                } catch {
                    return undefined;
                }
            }

            if (iat === undefined) {
                return undefined;
            }

            correct_entra_builtin_skew: {
                // See: https://github.com/keycloakify/oidc-spa/issues/162

                const expires_in = toNumber(oidcClientTsUser.__oidc_spa_tokenResponse["expires_in"]);

                if (expires_in === undefined) {
                    break correct_entra_builtin_skew;
                }

                let access_token_iat: number;
                let access_token_exp: number;

                try {
                    const accessTokenClaims = decodeJwt<Record<string, unknown>>(accessToken);

                    assert(accessTokenClaims instanceof Object);

                    const iat = toNumber(accessTokenClaims["iat"]);
                    const exp = toNumber(accessTokenClaims["exp"]);

                    assert(iat !== undefined);
                    assert(exp !== undefined);

                    access_token_iat = iat;
                    access_token_exp = exp;
                } catch {
                    break correct_entra_builtin_skew;
                }

                const access_token_expires_in = access_token_exp - access_token_iat;

                const builtin_skew_sec = access_token_expires_in - expires_in;

                iat += builtin_skew_sec;
            }

            return iat;
        })();

        const getServerDateNow = await (async (): Promise<() => number> => {
            const { __oidc_spa_localTimeWhenTokenIssued } = oidcClientTsUser;

            if (__oidc_spa_localTimeWhenTokenIssued === null) {
                const getAppServerDatNow = await createGetAppServerDateNow({
                    urlToSendHeadRequestTo: validRedirectUri
                });
                return getAppServerDatNow ?? (() => Date.now());
            }

            if (token_iat === undefined) {
                return currentGetServerDateNow ?? (() => Date.now());
            }

            const offset = token_iat * 1_000 - __oidc_spa_localTimeWhenTokenIssued;

            return () => Date.now() + offset;
        })();

        const issuedAtTime = (() => {
            if (token_iat !== undefined) {
                return token_iat * 1_000;
            }

            const localIssuedAt = oidcClientTsUser.__oidc_spa_localTimeWhenTokenIssued;
            const elapsed = localIssuedAt === null ? 0 : Date.now() - localIssuedAt;

            // Relative lifetimes must start in the same server clock used to check expiration.
            return getServerDateNow() - elapsed;
        })();

        const tokens_common: OidcTokens.Common = {
            accessToken,
            isAccessTokenDPoPBound,
            accessTokenExpirationTime: (() => {
                read_from_jwt: {
                    const expirationTime = readExpirationTimeInJwt(accessToken);

                    if (expirationTime === undefined) {
                        break read_from_jwt;
                    }

                    return expirationTime;
                }

                read_from_token_response_expires_at: {
                    const expires_at = toNumber(oidcClientTsUser.__oidc_spa_tokenResponse["expires_at"]);

                    if (expires_at === undefined) {
                        break read_from_token_response_expires_at;
                    }

                    return expires_at * 1000;
                }

                read_from_token_response_expires_in: {
                    const expires_in = toNumber(oidcClientTsUser.__oidc_spa_tokenResponse["expires_in"]);

                    if (expires_in === undefined) {
                        break read_from_token_response_expires_in;
                    }

                    return issuedAtTime + expires_in * 1_000;
                }

                assert(false, "Failed to get access token expiration time");
            })(),
            idToken,
            idTokenClaims,
            issuedAtTime,
            getServerDateNow
        };

        const tokens: OidcTokens =
            refreshToken === undefined
                ? id<OidcTokens.WithoutRefreshToken>({
                      ...tokens_common,
                      hasRefreshToken: false
                  })
                : id<OidcTokens.WithRefreshToken>({
                      ...tokens_common,
                      hasRefreshToken: true,
                      refreshToken,
                      isRefreshTokenDPoPBound,
                      refreshTokenExpirationTime: (() => {
                          for (const propertyName of [
                              "refresh_expires_at",
                              "refresh_token_expires_at"
                          ] as const) {
                              const expiresAt = toNumber(
                                  oidcClientTsUser.__oidc_spa_tokenResponse[propertyName]
                              );

                              if (expiresAt === undefined) {
                                  continue;
                              }

                              if (expiresAt === 0) {
                                  return INFINITY_TIME;
                              }

                              return expiresAt * 1000;
                          }

                          for (const propertyName of [
                              "refresh_expires_in",
                              "refresh_token_expires_in"
                          ] as const) {
                              const expiresIn = toNumber(
                                  oidcClientTsUser.__oidc_spa_tokenResponse[propertyName]
                              );

                              if (expiresIn === undefined) {
                                  continue;
                              }

                              if (expiresIn === 0) {
                                  return INFINITY_TIME;
                              }

                              return issuedAtTime + expiresIn * 1000;
                          }

                          read_from_jwt: {
                              const expirationTime = readExpirationTimeInJwt(refreshToken);

                              if (expirationTime === undefined) {
                                  break read_from_jwt;
                              }

                              return expirationTime;
                          }

                          return undefined;
                      })()
                  });

        if (exports_DPoP !== undefined) {
            exports_DPoP.registerAccessTokenForDPoP({
                configId,
                tokens: {
                    accessToken,
                    isAccessTokenDPoPBound,
                    getServerDateNow: () => tokens.getServerDateNow()
                }
            });
        }

        if (exports_tokenSubstitution !== undefined) {
            const placeholders = exports_tokenSubstitution.getTokensPlaceholders({
                configId,
                tokens
            });

            tokens.accessToken = placeholders.accessToken;
            tokens.idToken = placeholders.idToken;
            tokens.refreshToken = placeholders.refreshToken;
        }

        if (
            isFirstCall &&
            tokens.hasRefreshToken &&
            tokens.refreshTokenExpirationTime !== undefined &&
            tokens.refreshTokenExpirationTime < tokens.accessTokenExpirationTime
        ) {
            console.warn(
                [
                    "The OIDC refresh token expirationTime is shorter than the one of the access token.",
                    "This is very unusual and probably a misconfiguration."
                ].join(" ")
            );
        }

        return tokens;
    }

    return { oidcClientTsUserToTokens };
}

function toNumber(v: unknown): number | undefined {
    if (v === undefined || v === null) {
        return undefined;
    }
    if (typeof v === "string") {
        const v_n = parseFloat(v);

        assert(!isNaN(v_n), `3922033 ${v}`);

        return v_n;
    }

    assert(typeof v === "number", `2932202 ${v}`);

    return v;
}
