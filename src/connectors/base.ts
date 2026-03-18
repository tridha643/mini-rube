import { OpenAPIToolGenerator } from 'mcp-from-openapi';

export interface ConnectorConfig {
  slug: string;
  displayName: string;
  specUrl: string;
  baseUrl: string;
  authType: 'oauth2' | 'api_key' | 'bearer_token';
  authUrl?: string;
  tokenUrl?: string;
  scopes?: string[];
  authHeaderStyle: 'bearer' | 'raw' | 'basic';
  defaultHeaders?: Record<string, string>;
}

export interface TokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}

export interface TransformedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export interface ParameterMapping {
  inputKey: string;
  type: 'path' | 'query' | 'header' | 'cookie' | 'body' | 'formData';
  key: string;
  required?: boolean;
}

export interface ResolvedTool {
  name: string;
  operationId?: string;
  description: string;
  method: string;
  pathTemplate: string;
  inputSchema: any;
  mapper: ParameterMapping[];
  metadata: any;
}

export interface ToolRef {
  method: string;
  pathTemplate: string;
  inputSchema: any;
  mapper: ParameterMapping[];
  metadata: any;
}

export interface Connector {
  readonly config: ConnectorConfig;

  buildAuthParams(baseParams: URLSearchParams): URLSearchParams;

  exchangeToken(
    code: string,
    clientId: string,
    clientSecret: string,
    redirectUri: string,
  ): Promise<TokenResult>;

  resolveSpec(): Promise<ResolvedTool[]>;

  filterTools(tools: ResolvedTool[]): ResolvedTool[];

  buildAuthHeader(token: string): Record<string, string>;

  transformRequest(
    tool: ToolRef,
    flatParams: Record<string, any>,
    token: string,
  ): TransformedRequest;

  transformResponse?(raw: Response): Promise<any>;
}

function buildAuthHeaderForStyle(style: string, token: string): Record<string, string> {
  switch (style) {
    case 'raw':
      return { Authorization: token };
    case 'basic':
      return { Authorization: `Basic ${Buffer.from(token).toString('base64')}` };
    case 'bearer':
    default:
      return { Authorization: `Bearer ${token}` };
  }
}

/**
 * Use the mapper from mcp-from-openapi to build the HTTP request.
 * Each mapper entry tells us exactly where a param goes: path, query, header, or body.
 */
function buildRequestFromMapper(
  baseUrl: string,
  pathTemplate: string,
  method: string,
  mapper: ParameterMapping[],
  input: Record<string, any>,
): { url: string; body: string | undefined } {
  let path = pathTemplate;
  const query = new URLSearchParams();
  const headers: Record<string, string> = {};
  let bodyObj: Record<string, any> | undefined;

  for (const m of mapper) {
    const value = input[m.inputKey];
    if (value === undefined) continue;

    switch (m.type) {
      case 'path':
        path = path.replace(`{${m.key}}`, encodeURIComponent(String(value)));
        break;
      case 'query':
        query.set(m.key, String(value));
        break;
      case 'header':
        headers[m.key] = String(value);
        break;
      case 'body':
      case 'formData':
        if (!bodyObj) bodyObj = {};
        bodyObj[m.key] = value;
        break;
    }
  }

  // If no mapper entries matched but we have input, treat all input as body
  if (!bodyObj && mapper.length === 0 && Object.keys(input).length > 0) {
    const isRead = ['GET', 'HEAD', 'DELETE'].includes(method.toUpperCase());
    if (isRead) {
      for (const [k, v] of Object.entries(input)) {
        if (v !== undefined) query.set(k, String(v));
      }
    } else {
      bodyObj = input;
    }
  }

  const queryStr = query.toString();
  const url = `${baseUrl}${path}${queryStr ? '?' + queryStr : ''}`;
  const body = bodyObj ? JSON.stringify(bodyObj) : undefined;

  return { url, body };
}

export abstract class AbstractConnector implements Connector {
  abstract readonly config: ConnectorConfig;

  buildAuthParams(params: URLSearchParams): URLSearchParams {
    return params;
  }

  async exchangeToken(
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

  async resolveSpec(): Promise<ResolvedTool[]> {
    const specUrl = this.config.specUrl;
    let generator: OpenAPIToolGenerator;

    if (specUrl.startsWith('http://') || specUrl.startsWith('https://')) {
      generator = await OpenAPIToolGenerator.fromURL(specUrl, {
        baseUrl: this.config.baseUrl,
        validate: false,
      });
    } else {
      generator = await OpenAPIToolGenerator.fromFile(specUrl, {
        baseUrl: this.config.baseUrl,
        validate: false,
      });
    }

    const raw = await generator.generateTools({
      includeDeprecated: false,
    });

    const tools: ResolvedTool[] = raw.map((t) => ({
      name: t.name,
      operationId: t.metadata?.operationId,
      description: t.description || '',
      method: (t.metadata?.method || 'get').toLowerCase(),
      pathTemplate: t.metadata?.path || '',
      inputSchema: t.inputSchema || {},
      mapper: (t.mapper || []).map((m: any) => ({
        inputKey: m.inputKey,
        type: m.type,
        key: m.key,
        required: m.required,
      })),
      metadata: t.metadata || {},
    }));

    return tools;
  }

  filterTools(tools: ResolvedTool[]): ResolvedTool[] {
    return tools;
  }

  buildAuthHeader(token: string): Record<string, string> {
    return buildAuthHeaderForStyle(this.config.authHeaderStyle, token);
  }

  transformRequest(
    tool: ToolRef,
    flatParams: Record<string, any>,
    token: string,
  ): TransformedRequest {
    const mapper: ParameterMapping[] = tool.mapper || [];
    const serverUrl = tool.metadata?.servers?.[0]?.url || this.config.baseUrl;

    const { url, body } = buildRequestFromMapper(
      serverUrl,
      tool.pathTemplate,
      tool.method,
      mapper,
      flatParams,
    );

    return {
      url,
      method: tool.method.toUpperCase(),
      headers: {
        ...(this.config.defaultHeaders || {}),
        ...this.buildAuthHeader(token),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body,
    };
  }
}

export class GenericConnector extends AbstractConnector {
  readonly config: ConnectorConfig;

  constructor(config: ConnectorConfig) {
    super();
    this.config = config;
  }
}
