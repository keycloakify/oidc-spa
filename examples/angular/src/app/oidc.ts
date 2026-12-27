import { inject } from '@angular/core';
import { HttpClient, HttpContextToken } from '@angular/common/http';
import { oidcSpa, type RuntimeConfigs } from 'oidc-spa/angular';
import { decodeJwt } from 'oidc-spa/decode-jwt';
import { firstValueFrom } from 'rxjs';
import { z } from 'zod';

// Shape the browser's user around what the UI needs to display.
export type User_client = {
  displayName: string;
  email: string | undefined;
  avatarImgUrl: string;
  canSeeAdminNavigation: boolean;
};

export const {
  provideOidc,
  injectOidc,
  injectAutoLogout,
  getOidc,
  createOidcInterceptor,
  enforceLoginGuard,
} = oidcSpa
  .withUser<User_client>(async ({ isMock, idTokenClaims, accessToken }) => {
    if (isMock) {
      return {
        displayName: 'John Doe',
        email: 'john.doe@gmail.com',
        avatarImgUrl: 'userPictureFallback.svg',
        canSeeAdminNavigation: true,
      };
    }

    // This callback runs in Angular's injection context. You can load the user
    // from a protected backend API using an HttpClient-based service, for example:
    //   const apiService = inject(ApiService);
    //   return firstValueFrom(apiService.getUser());

    const { name, email, picture } = z
      .object({ name: z.string(), email: z.string().optional(), picture: z.string().optional() })
      .parse(idTokenClaims);
    const { roles } = z
      .object({ roles: z.array(z.string()).optional() })
      .parse(decodeJwt(accessToken));

    return {
      displayName: name,
      email,
      avatarImgUrl: picture || 'userPictureFallback.svg',
      canSeeAdminNavigation: roles?.includes('admin') ?? false,
    };
  })
  .withRuntimeConfigs(async (): Promise<RuntimeConfigs> => {
    const http = inject(HttpClient);

    const env = await firstValueFrom(
      http.get<Record<string, string>>('/api/express/oidc-client-env')
    );
    switch (env['OIDC_PROVIDER']) {
      case 'mock':
        return {
          mode: 'mock',
          isUserInitiallyLoggedIn: true,
        };
      case 'Keycloak':
        return {
          mode: 'real',
          issuerUri: env['KEYCLOAK_ISSUER_URI'],
          clientId: env['KEYCLOAK_CLIENT_ID'],
          authorizationParams: kcThemeParams,
          debugLogs: true,
        };
      case 'Keycloak2':
        return {
          mode: 'real',
          issuerUri: env['KEYCLOAK2_ISSUER_URI'],
          clientId: env['KEYCLOAK2_CLIENT_ID'],
          authorizationParams: kcThemeParams,
          debugLogs: true,
        };
      case 'Auth0':
        return {
          mode: 'real',
          issuerUri: env['AUTH0_ISSUER_URI'],
          clientId: env['AUTH0_CLIENT_ID'],
          authorizationParams: {
            audience: env['AUTH0_API_IDENTIFIER'],
          },
          idleSessionLifetimeInSeconds: parseInt(env['AUTH0_SSO_SESSION_IDLE_SECONDS']),
          debugLogs: true,
        };
      case 'EntraID':
        return {
          mode: 'real',
          issuerUri: env['ENTRA_ISSUER_URI'],
          clientId: env['ENTRA_CLIENT_ID'],
          scopes: ['profile', env['ENTRA_API_SCOPE']],
          debugLogs: true,
        };
      default:
        throw new Error('Unknown provider');
    }
  })
  .createUtils();

// Requests explicitly opt in to authentication; public requests carry no access token.
export const REQUIRE_ACCESS_TOKEN = new HttpContextToken<boolean>(() => false);

// Pass the app’s language and theme preferences to the Keycloak login pages.
const kcThemeParams = () => ({
  // Keycloak standard parameter.
  ui_locales: 'en',
  // This is a non standard parameter. See: https://docs.keycloakify.dev/starter-themes/shadcn-ui-tailwind
  'color-scheme': 'dark',
});
