import type { Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type {
  OAuthServerProvider,
  AuthorizationParams,
} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type {
  OAuthClientInformationFull,
  OAuthTokens,
  OAuthTokenRevocationRequest,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTokenError,
  InvalidScopeError,
  InvalidTargetError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { Store, randomToken, hash } from './store.js';

export interface AuthConfig {
  baseUrl: string;
  googleClientId: string;
  googleClientSecret: string;
  internalId?: string;
  internalSecret?: string;
  sendCalendar?: boolean;
  clientId: string;
  clientSecret: string;
}
export type Actor = { email: string; sub: string; id: string };
export const same = (a: Actor | undefined, b: Actor | undefined) =>
  !!a?.id && a.id === b?.id && a.sub === b.sub && a.email === b.email;
type Grant = { clientId: string; redirectUri: string; challenge: string; state?: string; family: string };
type Token = { clientId: string; family: string; expires: number };
type Flow = {
  nonce: string;
  verifier: string;
  browser: string;
  grant?: Grant;
  review?: string;
  organize?: string;
  internal?: Actor;
  group?: string;
};
export const calendarScopes = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.freebusy',
];
export const workspace = (actor: Actor) => actor.email.endsWith('@bikeeasy.org');
export const calendarKey = (a: Actor) => 'internal-calendar:' + hash(JSON.stringify([a.sub, a.id, a.email]));
export function verifyInternal(expected: Actor, actual: Actor, hd: unknown, scope: string) {
  if (
    !workspace(actual) ||
    !same(expected, actual) ||
    hd !== 'bikeeasy.org' ||
    !calendarScopes.every((s) => scope.split(' ').includes(s))
  )
    throw Error('Internal account or permissions mismatch');
}
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
export const cookie = (req: Request, name: string) =>
  (req.headers.cookie ?? '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(name + '='))
    ?.slice(name.length + 1);
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' };

export class Auth implements OAuthServerProvider {
  // The SDK forwards the verifier only when the provider performs PKCE itself.
  skipLocalPkceValidation = true;
  resource: URL;
  clientsStore;
  constructor(
    public config: AuthConfig,
    public store: Store,
    private resolve: (email: string, sub: string) => Promise<string | undefined>,
  ) {
    this.resource = new URL('/mcp', config.baseUrl);
    const client: OAuthClientInformationFull = {
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
      token_endpoint_auth_method: 'client_secret_post',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: 'scheduling',
    };
    this.clientsStore = {
      getClient: (id: string) =>
        id === client.client_id ? client : store.get<OAuthClientInformationFull>('client:' + hash(id)),
      registerClient: (input: Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>) => {
        const method = input.token_endpoint_auth_method ?? 'client_secret_post';
        if (
          input.redirect_uris.length !== 1 ||
          input.redirect_uris[0] !== client.redirect_uris[0] ||
          !['none', 'client_secret_post'].includes(method)
        )
          throw new InvalidClientMetadataError('Claude callback required');
        const registered = {
          ...client,
          client_id: randomToken(),
          client_id_issued_at: Math.floor(Date.now() / 1000),
          client_secret: method === 'none' ? undefined : randomToken(),
          token_endpoint_auth_method: method,
        };
        store.put('client:' + hash(registered.client_id), registered);
        return registered;
      },
    };
  }
  async active(a?: Actor) {
    return !!a?.id && (await this.resolve(a.email, a.sub)) === a.id;
  }
  async family(key: string) {
    const actor = this.store.get<Actor>('family:' + key);
    return (await this.active(actor)) ? actor : undefined;
  }
  checkResource(resource?: URL) {
    if (resource && resource.href !== this.resource.href) throw new InvalidTargetError('Wrong resource');
  }
  checkScopes(scopes?: string[]) {
    if (scopes?.some((s) => s !== 'scheduling')) throw new InvalidScopeError('Unsupported scope');
  }
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    this.checkResource(params.resource);
    this.checkScopes(params.scopes);
    if (!client.redirect_uris.includes(params.redirectUri)) throw new InvalidGrantError('Invalid redirect');
    this.googleLogin(res, {
      grant: {
        clientId: client.client_id,
        redirectUri: params.redirectUri,
        challenge: params.codeChallenge,
        state: params.state,
        family: randomToken(),
      },
    });
  }
  canConnect(actor: Actor) {
    return (
      workspace(actor) &&
      !!this.config.internalId &&
      !!this.config.internalSecret &&
      this.config.internalId !== this.config.googleClientId
    );
  }
  calendar(actor: Actor) {
    return this.canConnect(actor) ? this.store.get<string>(calendarKey(actor)) : undefined;
  }
  canSend(actor: Actor) {
    return this.config.sendCalendar === true && !!this.calendar(actor);
  }
  googleLogin(
    res: Response,
    target: { grant?: Grant; review?: string; organize?: string; internal?: Actor; group?: string },
  ) {
    const internal = target.internal;
    if (internal && !this.canConnect(internal)) throw Error('Unavailable');

    if (!this.config.googleClientId || !this.config.googleClientSecret) {
      res.status(503).send('Google authorization is not configured yet.');
      return;
    }
    const state = randomToken(),
      nonce = randomToken(),
      browser = randomToken(),
      verifier = randomToken();
    this.store.put('flow:' + hash(state), { ...target, nonce, browser: hash(browser), verifier }, 600);
    res.cookie('__Host-flow', browser, { ...cookieOptions, maxAge: 600000 });
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: internal ? this.config.internalId! : this.config.googleClientId,
      redirect_uri: this.config.baseUrl + (internal ? '/oauth/internal/callback' : '/oauth/google/callback'),
      response_type: 'code',
      scope: internal ? ['openid', 'email', ...calendarScopes].join(' ') : 'openid email',
      prompt: internal ? 'consent' : 'select_account',
      ...(internal ? { access_type: 'offline', hd: 'bikeeasy.org', login_hint: internal.email } : {}),
      state,
      nonce,
      code_challenge: hash(verifier),
      code_challenge_method: 'S256',
    }).toString();
    res.redirect(url.href);
  }
  async googleCallback(req: Request, res: Response, internalRoute = false) {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const flow = this.store.take<Flow>('flow:' + hash(state));
    res.clearCookie('__Host-flow', cookieOptions);
    if (
      !flow ||
      !!flow.internal !== internalRoute ||
      flow.browser !== hash(cookie(req, '__Host-flow') ?? '') ||
      typeof req.query.code !== 'string'
    )
      throw new Error('Authorization failed');
    const internal = flow.internal;
    if (internal && !this.canConnect(internal)) throw Error('Unavailable');
    const response = await fetch('https://oauth2.googleapis.com/token', {
      redirect: 'error',
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({
        client_id: internal ? this.config.internalId! : this.config.googleClientId,
        client_secret: internal ? this.config.internalSecret! : this.config.googleClientSecret,
        redirect_uri:
          this.config.baseUrl + (internal ? '/oauth/internal/callback' : '/oauth/google/callback'),
        code: req.query.code,
        code_verifier: flow.verifier,
        grant_type: 'authorization_code',
      }),
    });
    if (!response.ok) throw new Error('Authorization failed');
    const tokens = (await response.json()) as { id_token: string; refresh_token?: string; scope?: string };
    const { payload } = await jwtVerify(tokens.id_token, googleKeys, {
      audience: internal ? this.config.internalId! : this.config.googleClientId,
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
    });
    if (
      payload.nonce !== flow.nonce ||
      payload.email_verified !== true ||
      typeof payload.email !== 'string' ||
      typeof payload.sub !== 'string'
    )
      throw new Error('Account is not authorized');
    const email = payload.email.toLowerCase(),
      sub = payload.sub;
    if (flow.group) {
      const { candidateLink } = await import('./bookings.js');
      const invite = candidateLink(this.store, flow.group, email);
      if (!invite || !(await this.active(invite.owner))) {
        res
          .status(403)
          .send(
            'Use the Google account invited to this interview or ask the organizer for a private booking link.',
          );
        return;
      }
      res.set('Referrer-Policy', 'no-referrer');
      res.redirect('/book#' + invite.token);
      return;
    }
    const id = await this.resolve(email, sub);
    if (!id) throw Error('Membership required');
    const actor = { email, sub, id };
    if (internal) {
      verifyInternal(internal, actor, payload.hd, tokens.scope ?? '');
      if (!tokens.refresh_token) throw Error('Missing offline consent');
      this.store.put(calendarKey(actor), tokens.refresh_token);
    }
    if (flow.review && !same(actor, this.store.get<{ owner: Actor }>('plan:' + flow.review)?.owner))
      throw Error('Wrong organizer');
    const browserSession = randomToken();
    this.store.put('browser:' + hash(browserSession), { csrf: randomToken(), actor }, 1800);
    res.cookie('__Host-review', browserSession, { ...cookieOptions, maxAge: 1800000 });
    if (flow.organize !== undefined) {
      res.redirect('/organize' + (flow.organize ? '?poll=' + encodeURIComponent(flow.organize) : ''));
      return;
    }
    if (flow.review) {
      res.redirect('/review/' + encodeURIComponent(flow.review));
      return;
    }
    if (!flow.grant) throw new Error('Missing authorization');
    this.store.put('family:' + flow.grant.family, actor, 86400 * 30);
    const code = randomToken();
    this.store.put('code:' + hash(code), flow.grant, 120);
    const redirect = new URL(flow.grant.redirectUri);
    redirect.searchParams.set('code', code);
    if (flow.grant.state) redirect.searchParams.set('state', flow.grant.state);
    res.redirect(redirect.href);
  }
  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string) {
    const grant = this.store.get<Grant>('code:' + hash(code));
    if (!grant || grant.clientId !== client.client_id) throw new InvalidGrantError('Invalid grant');
    return grant.challenge;
  }
  issue(clientId: string, family: string): OAuthTokens {
    const access = randomToken(),
      refresh = randomToken();
    this.store.put(
      'access:' + hash(access),
      { clientId, family, expires: Math.floor(Date.now() / 1000) + 3600 },
      3600,
    );
    this.store.put('refresh:' + hash(refresh), { clientId, family }, 86400 * 30);
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'scheduling',
    };
  }
  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    verifier?: string,
    redirectUri?: string,
    resource?: URL,
  ) {
    this.checkResource(resource);
    const grant = this.store.take<Grant>('code:' + hash(code));
    if (
      !grant ||
      grant.clientId !== client.client_id ||
      grant.redirectUri !== redirectUri ||
      !verifier ||
      hash(verifier) !== grant.challenge
    )
      throw new InvalidGrantError('Invalid grant');
    return this.issue(client.client_id, grant.family);
  }
  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refresh: string,
    scopes?: string[],
    resource?: URL,
  ) {
    this.checkResource(resource);
    this.checkScopes(scopes);
    const token = this.store.take<Token>('refresh:' + hash(refresh));
    if (!token || token.clientId !== client.client_id || !(await this.family(token.family)))
      throw new InvalidGrantError('Invalid grant');
    return this.issue(token.clientId, token.family);
  }
  async verifyAccessToken(raw: string) {
    const token = this.store.get<Token>('access:' + hash(raw));
    const actor = token && (await this.family(token.family));
    if (!token || !actor) throw new InvalidTokenError('Invalid token');
    return {
      extra: { actor },
      token: raw,
      clientId: token.clientId,
      scopes: ['scheduling'],
      expiresAt: token.expires,
      resource: this.resource,
    };
  }
  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest) {
    for (const prefix of ['access:', 'refresh:']) {
      const token = this.store.get<Token>(prefix + hash(request.token));
      if (token?.clientId === client.client_id) {
        this.store.delete('family:' + token.family);
        this.store.delete(prefix + hash(request.token));
      }
    }
  }
}
