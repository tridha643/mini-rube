import { AbstractConnector, type ConnectorConfig, type ResolvedTool } from './base';

export class GitHubConnector extends AbstractConnector {
  readonly config: ConnectorConfig = {
    slug: 'github',
    displayName: 'GitHub',
    specUrl: 'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
    baseUrl: 'https://api.github.com',
    authType: 'oauth2',
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scopes: ['repo', 'read:org'],
    authHeaderStyle: 'bearer',
    defaultHeaders: { 'X-GitHub-Api-Version': '2022-11-28' },
  };

  override filterTools(tools: ResolvedTool[]): ResolvedTool[] {
    return tools.filter((t) => {
      const id = t.operationId || t.name || '';
      return !id.includes('deprecated');
    });
  }
}
