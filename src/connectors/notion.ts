import {
  AbstractConnector,
  type ConnectorConfig,
  type TokenResult,
} from './base';

export class NotionConnector extends AbstractConnector {
  readonly config: ConnectorConfig = {
    slug: 'notion',
    displayName: 'Notion',
    specUrl: 'https://raw.githubusercontent.com/Chriscbr/notion-openapi/main/openapi.json',
    baseUrl: 'https://api.notion.com',
    authType: 'oauth2',
    authUrl: 'https://api.notion.com/v1/oauth/authorize',
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    scopes: [],
    authHeaderStyle: 'bearer',
    defaultHeaders: { 'Notion-Version': '2022-06-28' },
  };

  override buildAuthParams(params: URLSearchParams): URLSearchParams {
    params.set('owner', 'user');
    return params;
  }

  override async exchangeToken(
    code: string,
    clientId: string,
    clientSecret: string,
    redirectUri: string,
  ): Promise<TokenResult> {
    const res = await fetch(this.config.tokenUrl!, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const data = (await res.json()) as any;
    if (!data.access_token) throw new Error(`No access_token: ${JSON.stringify(data)}`);
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in ? Number(data.expires_in) : undefined,
    };
  }
}
