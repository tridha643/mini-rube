import {
  AbstractConnector,
  type ConnectorConfig,
  type TransformedRequest,
  type ToolRef,
  type ResolvedTool,
} from './base';
import { OpenAPIToolGenerator } from 'mcp-from-openapi';
import { readFileSync } from 'node:fs';

export class LinearConnector extends AbstractConnector {
  readonly config: ConnectorConfig = {
    slug: 'linear',
    displayName: 'Linear',
    specUrl: './specs/linear.json',
    baseUrl: 'https://api.linear.app',
    authType: 'oauth2',
    authUrl: 'https://linear.app/oauth/authorize',
    tokenUrl: 'https://api.linear.app/oauth/token',
    scopes: ['read', 'write', 'issues:create'],
    authHeaderStyle: 'bearer',
  };

  /**
   * Linear uses a custom OpenAPI spec where each operation is a GraphQL
   * mutation/query posted to /graphql. Parse the spec manually since the
   * structure uses requestBody with query+variables.
   */
  override async resolveSpec(): Promise<ResolvedTool[]> {
    const specUrl = this.config.specUrl;
    let spec: any;

    if (specUrl.startsWith('http://') || specUrl.startsWith('https://')) {
      const res = await fetch(specUrl);
      spec = await res.json();
    } else {
      spec = JSON.parse(readFileSync(specUrl, 'utf8'));
    }

    const tools: ResolvedTool[] = [];

    for (const [path, methods] of Object.entries(spec.paths || {})) {
      for (const [method, op] of Object.entries(methods as any)) {
        const operation = op as any;
        const rbSchema = operation?.requestBody?.content?.['application/json']?.schema;
        if (!rbSchema) continue;

        const varProps = rbSchema?.properties?.variables?.properties || {};
        const varRequired = rbSchema?.properties?.variables?.required || [];
        const defaultQuery = rbSchema?.properties?.query?.default;

        const inputSchema: any = {
          type: 'object',
          properties: { ...varProps },
          required: [...varRequired],
        };

        const mapper = Object.keys(varProps).map((key) => ({
          inputKey: key,
          type: 'body' as const,
          key,
          required: varRequired.includes(key),
        }));

        tools.push({
          name: operation.operationId || `${method}_${path}`,
          operationId: operation.operationId,
          description: operation.description || operation.summary || '',
          method: method.toLowerCase(),
          pathTemplate: '/graphql',
          inputSchema,
          mapper,
          metadata: {
            path: '/graphql',
            method: method.toLowerCase(),
            operationId: operation.operationId,
            defaultQuery,
            isGraphQL: true,
          },
        });
      }
    }

    return tools;
  }

  /**
   * Linear tools always POST to /graphql with { query, variables }.
   * The mapper body params become the variables object.
   */
  override transformRequest(
    tool: ToolRef,
    flatParams: Record<string, any>,
    token: string,
  ): TransformedRequest {
    const meta = (tool.metadata as any) || {};
    const query = flatParams.query ?? meta.defaultQuery ?? '';

    let variables: Record<string, any> = {};
    for (const [k, v] of Object.entries(flatParams)) {
      if (k === 'query') continue;
      if (k === 'variables' && typeof v === 'object' && v !== null && !Array.isArray(v)) {
        Object.assign(variables, v);
      } else {
        variables[k] = v;
      }
    }

    return {
      url: `${this.config.baseUrl}/graphql`,
      method: 'POST',
      headers: {
        ...this.buildAuthHeader(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    };
  }
}
