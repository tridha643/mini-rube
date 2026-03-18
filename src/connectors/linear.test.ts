import { test, expect, describe } from 'bun:test';
import { LinearConnector } from './linear';
import type { ToolRef } from './base';

function makeTool(meta: Record<string, any> = {}): ToolRef {
  return {
    method: 'post',
    pathTemplate: '/graphql',
    inputSchema: {},
    mapper: [],
    metadata: { isGraphQL: true, defaultQuery: 'mutation CreateIssue($title: String!, $teamId: String!) { issueCreate(input: { title: $title, teamId: $teamId }) { issue { id } } }', ...meta },
  };
}

function parseBody(req: { body?: string }) {
  return JSON.parse(req.body || '{}');
}

describe('LinearConnector.transformRequest', () => {
  const connector = new LinearConnector();
  const token = 'lin_test_token';

  test('flat params produce correct { query, variables }', () => {
    const req = connector.transformRequest(makeTool(), { title: 'Bug', teamId: 'T1' }, token);
    const body = parseBody(req);

    expect(req.url).toBe('https://api.linear.app/graphql');
    expect(req.method).toBe('POST');
    expect(req.headers['Authorization']).toBe(`Bearer ${token}`);
    expect(req.headers['Content-Type']).toBe('application/json');
    expect(body.query).toContain('mutation CreateIssue');
    expect(body.variables).toEqual({ title: 'Bug', teamId: 'T1' });
  });

  test('nested variables key is unwrapped', () => {
    const req = connector.transformRequest(makeTool(), { variables: { title: 'Bug', teamId: 'T1' } }, token);
    const body = parseBody(req);

    expect(body.variables).toEqual({ title: 'Bug', teamId: 'T1' });
    expect(body.query).toContain('mutation CreateIssue');
  });

  test('explicit query + nested variables both handled', () => {
    const customQuery = 'mutation { custom }';
    const req = connector.transformRequest(makeTool(), { query: customQuery, variables: { title: 'X' } }, token);
    const body = parseBody(req);

    expect(body.query).toBe(customQuery);
    expect(body.variables).toEqual({ title: 'X' });
  });

  test('mixed style: query + flat params', () => {
    const customQuery = 'mutation { custom }';
    const req = connector.transformRequest(makeTool(), { query: customQuery, title: 'Y', teamId: 'T2' }, token);
    const body = parseBody(req);

    expect(body.query).toBe(customQuery);
    expect(body.variables).toEqual({ title: 'Y', teamId: 'T2' });
  });

  test('empty params produce empty variables', () => {
    const req = connector.transformRequest(makeTool(), {}, token);
    const body = parseBody(req);

    expect(body.query).toContain('mutation CreateIssue');
    expect(body.variables).toEqual({});
  });

  test('missing metadata defaultQuery defaults query to empty string', () => {
    const tool = makeTool({ defaultQuery: undefined });
    const req = connector.transformRequest(tool, { title: 'Z' }, token);
    const body = parseBody(req);

    expect(body.query).toBe('');
    expect(body.variables).toEqual({ title: 'Z' });
  });

  test('nested variables merged with flat params', () => {
    const req = connector.transformRequest(makeTool(), { priority: 1, variables: { title: 'Mix', teamId: 'T3' } }, token);
    const body = parseBody(req);

    expect(body.variables).toEqual({ priority: 1, title: 'Mix', teamId: 'T3' });
  });
});
