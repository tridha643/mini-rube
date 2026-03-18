import { AbstractConnector, type ConnectorConfig } from './base';

export class SlackConnector extends AbstractConnector {
  readonly config: ConnectorConfig = {
    slug: 'slack',
    displayName: 'Slack',
    specUrl: 'https://raw.githubusercontent.com/slackapi/slack-api-specs/master/web-api/slack_web_openapi_v2.json',
    baseUrl: 'https://slack.com/api',
    authType: 'oauth2',
    authUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scopes: ['chat:write', 'channels:read', 'users:read'],
    authHeaderStyle: 'bearer',
  };
}
