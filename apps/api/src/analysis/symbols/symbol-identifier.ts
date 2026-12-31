import type {
  AnalysisFileInput,
  IdentifiedEndpoint,
  IdentifiedModel,
} from '../analysis.types';

function joinRoute(base: string, sub: string): string {
  const b = base.replace(/^\/+|\/+$/g, '');
  const s = sub.replace(/^\/+|\/+$/g, '');
  const combined = [b, s].filter(Boolean).join('/');
  return combined ? `/${combined}` : '/';
}

export function identifyEndpointsAndModels(files: AnalysisFileInput[]): {
  endpoints: IdentifiedEndpoint[];
  models: IdentifiedModel[];
} {
  const endpoints: IdentifiedEndpoint[] = [];
  const models: IdentifiedModel[] = [];

  for (const file of files) {
    const lines = file.content.split(/\r?\n/);
    let currentControllerPrefix = '';

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const lineNo = i + 1;

      // NestJS controller prefix
      const ctrlMatch = line.match(/@Controller\((?:\s*['"]([^'"]*)['"]\s*)?\)/);
      if (ctrlMatch) {
        currentControllerPrefix = ctrlMatch[1] ?? '';
        continue;
      }

      // NestJS HTTP method decorators
      const nestRoute = line.match(
        /@(Get|Post|Put|Patch|Delete|Head|Options)\((?:\s*['"]([^'"]*)['"]\s*)?\)/,
      );
      if (nestRoute) {
        const nextLine = lines[i + 1] ?? lines[i + 2] ?? '';
        const handlerMatch = nextLine.match(/(?:async\s+)?(\w+)\s*\(/);
        endpoints.push({
          method: nestRoute[1].toUpperCase(),
          path: joinRoute(currentControllerPrefix, nestRoute[2] ?? ''),
          handler: handlerMatch ? handlerMatch[1] : null,
          framework: 'NestJS',
          filePath: file.path,
          line: lineNo,
        });
        continue;
      }

      // Express / Fastify style routes
      const expressMatch = line.match(
        /\b(app|router|server)\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/,
      );
      if (expressMatch) {
        endpoints.push({
          method: expressMatch[2].toUpperCase(),
          path: expressMatch[3].startsWith('/') ? expressMatch[3] : `/${expressMatch[3]}`,
          handler: null,
          framework: 'Express',
          filePath: file.path,
          line: lineNo,
        });
        continue;
      }

      // FastAPI / Flask decorators
      const pyRoute = line.match(
        /@(app|router|bp)\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/,
      );
      if (pyRoute) {
        const nextLine = lines[i + 1] ?? '';
        const defMatch = nextLine.match(/(?:async\s+)?def\s+(\w+)\s*\(/);
        endpoints.push({
          method: pyRoute[2] === 'route' ? 'GET' : pyRoute[2].toUpperCase(),
          path: pyRoute[3].startsWith('/') ? pyRoute[3] : `/${pyRoute[3]}`,
          handler: defMatch ? defMatch[1] : null,
          framework: pyRoute[1] === 'bp' ? 'Flask' : 'FastAPI',
          filePath: file.path,
          line: lineNo,
        });
        continue;
      }

      // SQL CREATE TABLE models
      const sqlTableMatch = line.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[\w"]+\.)?"?(\w+)"?/i,
      );
      if (sqlTableMatch) {
        const fields: string[] = [];
        for (let j = i + 1; j < lines.length && j < i + 60; j += 1) {
          const bodyLine = lines[j].trim();
          if (bodyLine.startsWith(')')) break;
          const colMatch = bodyLine.match(/^"?([a-z_][a-z0-9_]*)"?\s+[A-Z]/i);
          if (
            colMatch &&
            !/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK)$/i.test(colMatch[1])
          ) {
            fields.push(colMatch[1]);
          }
        }
        models.push({
          name: sqlTableMatch[1],
          kind: 'sql_table',
          fields,
          filePath: file.path,
          line: lineNo,
        });
        continue;
      }

      // Prisma model
      const prismaMatch = line.match(/^model\s+(\w+)\s*\{/);
      if (prismaMatch) {
        const fields: string[] = [];
        for (let j = i + 1; j < lines.length && j < i + 60; j += 1) {
          const bodyLine = lines[j].trim();
          if (bodyLine.startsWith('}')) break;
          const fMatch = bodyLine.match(/^(\w+)\s+\w+/);
          if (fMatch && !fMatch[1].startsWith('@@')) {
            fields.push(fMatch[1]);
          }
        }
        models.push({
          name: prismaMatch[1],
          kind: 'prisma_model',
          fields,
          filePath: file.path,
          line: lineNo,
        });
        continue;
      }

      // TypeORM @Entity()
      if (/@Entity\(/.test(line)) {
        const nextLine = lines[i + 1] ?? '';
        const clsMatch = nextLine.match(/class\s+(\w+)/);
        if (clsMatch) {
          models.push({
            name: clsMatch[1],
            kind: 'entity',
            fields: [],
            filePath: file.path,
            line: lineNo,
          });
        }
      }
    }
  }

  return { endpoints, models };
}
