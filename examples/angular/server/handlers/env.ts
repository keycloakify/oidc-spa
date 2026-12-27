import express from 'express';
import { toFetchHandler } from 'srvx/node';

const BASE_PATH = '/api/env' as const;

const api = express.Router();

api.get('/oidc-client', (_req, res) => {
  res.json({
    OIDC_PROVIDER: process.env['OIDC_PROVIDER'],

    KEYCLOAK_ISSUER_URI: process.env['KEYCLOAK_ISSUER_URI'],
    KEYCLOAK_CLIENT_ID: process.env['KEYCLOAK_CLIENT_ID'],

    KEYCLOAK2_ISSUER_URI: process.env['KEYCLOAK2_ISSUER_URI'],
    KEYCLOAK2_CLIENT_ID: process.env['KEYCLOAK2_CLIENT_ID'],

    AUTH0_ISSUER_URI: process.env['AUTH0_ISSUER_URI'],
    AUTH0_CLIENT_ID: process.env['AUTH0_CLIENT_ID'],
    AUTH0_API_IDENTIFIER: process.env['AUTH0_API_IDENTIFIER'],
    AUTH0_SSO_SESSION_IDLE_SECONDS: process.env['AUTH0_SSO_SESSION_IDLE_SECONDS'],

    ENTRA_ISSUER_URI: process.env['ENTRA_ISSUER_URI'],
    ENTRA_CLIENT_ID: process.env['ENTRA_CLIENT_ID'],
    ENTRA_API_SCOPE: process.env['ENTRA_API_SCOPE'],
  });
});

const app = express();
app.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(BASE_PATH, api);
app.use((_req, res) => {
  res.sendStatus(404);
});

export default {
  BASE_PATH,
  fetch: toFetchHandler(app),
};
