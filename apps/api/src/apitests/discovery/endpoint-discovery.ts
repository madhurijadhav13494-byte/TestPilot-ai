import type {
  ApiParameterSpec,
  ApiResponseSpec,
  DiscoveredApiEndpoint,
  HttpMethod,
  JsonSchemaSpec,
  OpenApiImportResult,
} from './discovery.types';

const HTTP_METHODS = new Set<HttpMethod>([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

function normalizeMethod(raw: string): HttpMethod | null {
  const upper = raw.trim().toUpperCase() as HttpMethod;
  return HTTP_METHODS.has(upper) ? upper : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeSchema(raw: unknown, rootDoc: Record<string, unknown>): JsonSchemaSpec | undefined {
  if (!isRecord(raw)) return undefined;
  if (typeof raw.$ref === 'string' && raw.$ref.startsWith('#/')) {
    const parts = raw.$ref.slice(2).split('/');
    let cursor: unknown = rootDoc;
    for (const part of parts) {
      if (isRecord(cursor) && part in cursor) {
        cursor = cursor[part];
      } else {
        return undefined;
      }
    }
    return normalizeSchema(cursor, rootDoc);
  }

  const schema: JsonSchemaSpec = {};
  if (typeof raw.type === 'string') schema.type = raw.type;
  if (Array.isArray(raw.required)) {
    schema.required = raw.required.filter((item): item is string => typeof item === 'string');
  }
  if (Array.isArray(raw.enum)) {
    schema.enum = raw.enum;
  }
  if (isRecord(raw.properties)) {
    const props: Record<string, JsonSchemaSpec> = {};
    for (const [k, v] of Object.entries(raw.properties)) {
      const resolved = normalizeSchema(v, rootDoc);
      if (resolved) props[k] = resolved;
    }
    schema.properties = props;
  }
  if (raw.items !== undefined) {
    const itemsSchema = normalizeSchema(raw.items, rootDoc);
    if (itemsSchema) schema.items = itemsSchema;
  }
  return schema;
}

export function isGraphQlSpecInput(input: unknown): boolean {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return false;
    return (
      /\btype\s+(Query|Mutation|Subscription)\s*\{/m.test(trimmed) ||
      /\bschema\s*\{[^}]*\bquery\s*:/m.test(trimmed) ||
      /\b(query|mutation)\s+\w*\s*(\([^)]*\))?\s*\{/m.test(trimmed)
    );
  }
  if (isRecord(input)) {
    if (input.protocol === 'graphql' || input.graphql === true) return true;
    if (typeof input.query === 'string' && !('openapi' in input) && !('swagger' in input)) {
      return true;
    }
    if (isRecord(input.__schema)) return true;
  }
  return false;
}

export function importOpenApiSpec(input: unknown): OpenApiImportResult {
  let doc: unknown = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) {
      throw new Error('OpenAPI spec string must not be empty');
    }
    try {
      doc = JSON.parse(trimmed) as unknown;
    } catch {
      throw new Error('OpenAPI spec must be valid JSON');
    }
  }

  if (!isRecord(doc)) {
    throw new Error('OpenAPI spec must be a JSON object');
  }

  const specVersion =
    typeof doc.openapi === 'string'
      ? doc.openapi
      : typeof doc.swagger === 'string'
        ? doc.swagger
        : '3.0.0';
  const info = isRecord(doc.info) ? doc.info : {};
  const title = typeof info.title === 'string' ? info.title : 'Imported API';

  let baseUrl: string | null = null;
  if (Array.isArray(doc.servers) && doc.servers.length > 0) {
    const first = doc.servers[0];
    if (isRecord(first) && typeof first.url === 'string') {
      baseUrl = first.url;
    }
  } else if (typeof doc.host === 'string') {
    const scheme = Array.isArray(doc.schemes) && typeof doc.schemes[0] === 'string' ? doc.schemes[0] : 'https';
    const basePath = typeof doc.basePath === 'string' ? doc.basePath : '';
    baseUrl = `${scheme}://${doc.host}${basePath}`;
  }

  const components = isRecord(doc.components) ? doc.components : {};
  const securityDefs = isRecord(components.securitySchemes)
    ? components.securitySchemes
    : isRecord(doc.securityDefinitions)
      ? doc.securityDefinitions
      : {};
  const securitySchemes = Object.keys(securityDefs);

  const globalSecurity = Array.isArray(doc.security) ? doc.security : [];
  const globalAuthSchemes: string[] = [];
  for (const item of globalSecurity) {
    if (isRecord(item)) {
      for (const k of Object.keys(item)) {
        if (!globalAuthSchemes.includes(k)) globalAuthSchemes.push(k);
      }
    }
  }

  const paths = isRecord(doc.paths) ? doc.paths : {};
  const endpoints: DiscoveredApiEndpoint[] = [];

  for (const [pathKey, pathItem] of Object.entries(paths)) {
    if (!isRecord(pathItem)) continue;
    const sharedParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const [rawMethod, operation] of Object.entries(pathItem)) {
      const method = normalizeMethod(rawMethod);
      if (!method || !isRecord(operation)) continue;

      const opParams = Array.isArray(operation.parameters) ? operation.parameters : [];
      const parameters: ApiParameterSpec[] = [];
      const requestHeaders = new Set<string>();

      for (const param of [...sharedParams, ...opParams]) {
        if (!isRecord(param) || typeof param.name !== 'string') continue;
        const location =
          param.in === 'path' ||
          param.in === 'query' ||
          param.in === 'header' ||
          param.in === 'cookie'
            ? param.in
            : 'query';
        if (location === 'header') {
          requestHeaders.add(param.name);
        }
        parameters.push({
          name: param.name,
          in: location,
          required: location === 'path' ? true : Boolean(param.required),
          schema: normalizeSchema(param.schema, doc),
          description: typeof param.description === 'string' ? param.description : undefined,
        });
      }

      let requestBodySchema: JsonSchemaSpec | undefined;
      if (isRecord(operation.requestBody) && isRecord(operation.requestBody.content)) {
        const jsonContent = operation.requestBody.content['application/json'];
        if (isRecord(jsonContent)) {
          requestHeaders.add('Content-Type');
          requestBodySchema = normalizeSchema(jsonContent.schema, doc);
        }
      }

      const responses: ApiResponseSpec[] = [];
      if (isRecord(operation.responses)) {
        for (const [statusKey, respVal] of Object.entries(operation.responses)) {
          const code = Number(statusKey);
          if (!Number.isInteger(code) || code < 100 || code > 599) continue;
          const respObj = isRecord(respVal) ? respVal : {};
          const content = isRecord(respObj.content) ? respObj.content : {};
          const jsonContent = isRecord(content['application/json'])
            ? content['application/json']
            : undefined;
          responses.push({
            statusCode: code,
            description: typeof respObj.description === 'string' ? respObj.description : undefined,
            contentType: jsonContent ? 'application/json' : undefined,
            schema: jsonContent
              ? normalizeSchema(jsonContent.schema, doc)
              : normalizeSchema(respObj.schema, doc),
          });
        }
      }
      if (responses.length === 0) {
        responses.push({ statusCode: method === 'POST' ? 201 : 200 });
      }

      const opSecurity = Array.isArray(operation.security) ? operation.security : undefined;
      let authSchemes = globalAuthSchemes;
      if (opSecurity) {
        authSchemes = [];
        for (const item of opSecurity) {
          if (isRecord(item)) {
            for (const k of Object.keys(item)) {
              if (!authSchemes.includes(k)) authSchemes.push(k);
            }
          }
        }
      }

      endpoints.push({
        method,
        path: pathKey.startsWith('/') ? pathKey : `/${pathKey}`,
        operationId: typeof operation.operationId === 'string' ? operation.operationId : undefined,
        summary: typeof operation.summary === 'string' ? operation.summary : undefined,
        source: 'openapi',
        parameters,
        requestHeaders: Array.from(requestHeaders),
        requestBodySchema,
        responses,
        requiresAuth: authSchemes.length > 0,
        authSchemes,
        tags: Array.isArray(operation.tags)
          ? operation.tags.filter((t): t is string => typeof t === 'string')
          : [],
      });
    }
  }

  return {
    specVersion,
    title,
    baseUrl,
    securitySchemes,
    endpoints,
  };
}

export function discoverEndpointsFromSource(
  files: ReadonlyArray<{ path: string; content: string }>,
): DiscoveredApiEndpoint[] {
  const discovered: DiscoveredApiEndpoint[] = [];
  const seen = new Set<string>();

  const add = (
    method: HttpMethod,
    rawPath: string,
    requiresAuth: boolean,
    summary: string,
  ) => {
    const cleanPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const key = `${method} ${cleanPath}`;
    if (seen.has(key)) return;
    seen.add(key);

    const pathParams = Array.from(cleanPath.matchAll(/[:{]([a-zA-Z0-9_]+)\}?/g)).map((m) => ({
      name: m[1],
      in: 'path' as const,
      required: true,
      schema: { type: 'string' },
    }));

    discovered.push({
      method,
      path: cleanPath,
      summary,
      source: 'source',
      parameters: pathParams,
      requestHeaders: method === 'POST' || method === 'PUT' || method === 'PATCH'
        ? ['Content-Type']
        : [],
      responses: [
        { statusCode: method === 'POST' ? 201 : 200, contentType: 'application/json' },
      ],
      requiresAuth,
      authSchemes: requiresAuth ? ['bearerAuth'] : [],
      tags: [],
    });
  };

  for (const file of files) {
    const content = file.content;
    const fileHasAuth = /UseGuards|SessionAuthGuard|@auth|Depends\(get_current_user\)|jwt/i.test(
      content,
    );

    // NestJS @Controller('prefix') + @Get('sub')
    const controllerMatch = content.match(/@Controller\((?:['"`]([^'"`]*)['"`])?\)/);
    const controllerPrefix = controllerMatch?.[1] ? `/${controllerMatch[1].replace(/^\/+|\/+$/g, '')}` : '';
    const nestRegex = /@(Get|Post|Put|Patch|Delete)\((?:['"`]([^'"`]*)['"`])?\)/g;
    let match: RegExpExecArray | null;
    while ((match = nestRegex.exec(content)) !== null) {
      const method = normalizeMethod(match[1]);
      if (!method) continue;
      const sub = (match[2] ?? '').replace(/^\/+/, '');
      const fullPath = `${controllerPrefix}${sub ? `/${sub}` : ''}` || '/';
      add(method, fullPath, fileHasAuth, `Discovered from ${file.path}`);
    }

    // Express/Fastify app.get('/path', ...) or router.post('/path', ...)
    const expressRegex = /\b(?:app|router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g;
    while ((match = expressRegex.exec(content)) !== null) {
      const method = normalizeMethod(match[1]);
      if (!method) continue;
      add(method, match[2], fileHasAuth, `Discovered from ${file.path}`);
    }

    // FastAPI/Flask @app.get('/path') / @router.post('/path')
    const pyRegex = /@(?:app|router)\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/g;
    while ((match = pyRegex.exec(content)) !== null) {
      const method = normalizeMethod(match[1]);
      if (!method) continue;
      add(method, match[2], fileHasAuth, `Discovered from ${file.path}`);
    }
  }

  return discovered;
}

export function mergeDiscoveredEndpoints(
  ...groups: ReadonlyArray<ReadonlyArray<DiscoveredApiEndpoint>>
): DiscoveredApiEndpoint[] {
  const byKey = new Map<string, DiscoveredApiEndpoint>();
  for (const group of groups) {
    for (const ep of group) {
      const key = `${ep.method} ${ep.path}`;
      if (!byKey.has(key)) {
        byKey.set(key, ep);
      }
    }
  }
  return Array.from(byKey.values());
}
