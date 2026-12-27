import { ApplicationConfig, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  provideRouter,
  RedirectCommand,
  Router,
  withNavigationErrorHandler,
} from '@angular/router';
import { OidcInitializationError } from 'oidc-spa/angular';
import { routes } from './app.routes';
import { createOidcInterceptor, provideOidc, REQUIRE_ACCESS_TOKEN } from './oidc';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      // enforceLoginGuard throws on protected navigation if OIDC initialization failed.
      // Public pages remain accessible, so show the error and redirect to the home page.
      withNavigationErrorHandler(({ error }) => {
        if (error instanceof OidcInitializationError) {
          alert(error.message);
          return new RedirectCommand(inject(Router).parseUrl('/'));
        }
        return undefined;
      })
    ),
    provideHttpClient(
      withInterceptors([
        createOidcInterceptor({
          shouldInjectAccessToken: (req) => req.context.get(REQUIRE_ACCESS_TOKEN),
        }),
      ])
    ),
    provideOidc(),
  ],
};
