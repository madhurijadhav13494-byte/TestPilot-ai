import type { ExecutionReportData } from '../reports.types';

const PAGE_WIDTH = 612; // US Letter width in points
const PAGE_HEIGHT = 792; // US Letter height in points
const MARGIN_LEFT = 48;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 48;
const MAX_CHARS_PER_LINE = 92;

interface TextCommand {
  text: string;
  font: 'F1' | 'F2'; // F1 = Helvetica, F2 = Helvetica-Bold
  size: number;
  x: number;
  y: number;
  gray?: number;
}

function sanitizePdfText(input: string): string {
  return input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const cleaned = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];
  if (cleaned.length <= maxChars) return [cleaned];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function buildPdfDocument(pages: TextCommand[][]): Buffer {
  // Objects:
  // 1: Catalog
  // 2: Pages
  // 3: Font Helvetica (/F1)
  // 4: Font Helvetica-Bold (/F2)
  // 5..: alternating Page + Content stream pairs
  const objects: string[] = [];
  const pageObjectIds: number[] = [];

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

  let nextObjId = 5;
  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const cmds = pages[pageIdx];
    const streamLines: string[] = [];

    for (const cmd of cmds) {
      const gray = cmd.gray ?? 0;
      streamLines.push('BT');
      streamLines.push(`${gray.toFixed(2)} g`);
      streamLines.push(`/${cmd.font} ${cmd.size} Tf`);
      streamLines.push(`${cmd.x.toFixed(1)} ${cmd.y.toFixed(1)} Td`);
      streamLines.push(`(${sanitizePdfText(cmd.text)}) Tj`);
      streamLines.push('ET');
    }

    // Footer page number
    const footer = `Page ${pageIdx + 1} of ${pages.length} - TestPilot AI Quality Report`;
    streamLines.push('BT');
    streamLines.push('0.45 g');
    streamLines.push('/F1 8 Tf');
    streamLines.push(`${MARGIN_LEFT.toFixed(1)} 24.0 Td`);
    streamLines.push(`(${sanitizePdfText(footer)}) Tj`);
    streamLines.push('ET');

    const stream = streamLines.join('\n');
    const contentByteLength = Buffer.byteLength(stream, 'utf8');

    const pageId = nextObjId++;
    const contentId = nextObjId++;
    pageObjectIds.push(pageId);

    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${contentByteLength} >>\nstream\n${stream}\nendstream`;
  }

  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjectIds.length} >>`;

  const chunks: Buffer[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const pushStr = (str: string) => {
    const buf = Buffer.from(str, 'utf8');
    chunks.push(buf);
    byteOffset += buf.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const totalObjects = nextObjId - 1;
  for (let id = 1; id <= totalObjects; id++) {
    offsets[id] = byteOffset;
    pushStr(`${id} 0 obj\n${objects[id]}\nendobj\n`);
  }

  const xrefOffset = byteOffset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id++) {
    pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return Buffer.concat(chunks);
}

/**
 * Generates a valid, multi-page PDF 1.4 execution report buffer containing
 * execution metadata, summary metrics, individual test results, stack traces,
 * detected issues, artifacts, and recent logs.
 */
export function buildExecutionReportPdf(data: ExecutionReportData): Buffer {
  const pages: TextCommand[][] = [];
  let currentPage: TextCommand[] = [];
  let y = PAGE_HEIGHT - MARGIN_TOP;

  const newPage = () => {
    if (currentPage.length > 0) pages.push(currentPage);
    currentPage = [];
    y = PAGE_HEIGHT - MARGIN_TOP;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      newPage();
    }
  };

  const writeLine = (
    text: string,
    opts: { font?: 'F1' | 'F2'; size?: number; indent?: number; gap?: number; gray?: number } = {},
  ) => {
    const font = opts.font ?? 'F1';
    const size = opts.size ?? 9.5;
    const indent = opts.indent ?? 0;
    const lineHeight = opts.gap ?? size + 4;
    const charLimit = Math.max(
      24,
      Math.floor(MAX_CHARS_PER_LINE * (9.5 / size) - indent / 5),
    );
    const wrapped = wrapText(text, charLimit);
    for (const part of wrapped) {
      ensureSpace(lineHeight);
      currentPage.push({
        text: part,
        font,
        size,
        x: MARGIN_LEFT + indent,
        y,
        gray: opts.gray,
      });
      y -= lineHeight;
    }
  };

  const writeSectionTitle = (title: string) => {
    y -= 6;
    ensureSpace(24);
    writeLine(title, { font: 'F2', size: 12, gap: 18, gray: 0.08 });
  };

  const { execution } = data;
  const durationSec = (execution.summary.durationMs / 1000).toFixed(2);
  const coverageLabel =
    execution.summary.coveragePercent !== null
      ? `${execution.summary.coveragePercent.toFixed(1)}%`
      : 'N/A';

  // Header
  writeLine('TestPilot AI - Test Execution Report', {
    font: 'F2',
    size: 18,
    gap: 24,
    gray: 0.05,
  });
  writeLine(`Generated: ${data.generatedAt}`, { size: 9, gray: 0.4, gap: 16 });

  // Execution Overview
  writeSectionTitle('1. Execution Overview');
  writeLine(`Execution ID: ${execution.id}`);
  writeLine(`Organization: ${execution.organizationName}`);
  writeLine(`Repository: ${execution.repositoryFullName}`);
  writeLine(
    `Branch: ${execution.branch} | Commit: ${execution.commitSha ?? 'N/A'}${execution.prNumber ? ` | PR #${execution.prNumber}` : ''}`,
  );
  writeLine(
    `Runtime: ${execution.language} / ${execution.framework} (${execution.environment})`,
  );
  writeLine(
    `Status: ${execution.status.toUpperCase()} | Exit Code: ${execution.exitCode ?? 'N/A'} | Worker: ${execution.workerId ?? 'N/A'}`,
  );
  writeLine(
    `Started: ${execution.startedAt ?? 'N/A'} | Finished: ${execution.finishedAt ?? 'N/A'}`,
  );
  if (execution.error) {
    writeLine(`Error: ${execution.error}`, { gray: 0.2 });
  }

  // Summary Metrics
  writeSectionTitle('2. Result Summary');
  writeLine(
    `Total: ${execution.summary.total} | Passed: ${execution.summary.passed} | Failed: ${execution.summary.failed} | Skipped: ${execution.summary.skipped}`,
    { font: 'F2', size: 10, gap: 15 },
  );
  writeLine(`Duration: ${durationSec}s | Coverage: ${coverageLabel}`);

  // Test Results
  writeSectionTitle(`3. Test Case Results (${data.testResults.length})`);
  if (data.testResults.length === 0) {
    writeLine('No individual test case results were reported.', { gray: 0.4 });
  } else {
    for (const tr of data.testResults) {
      const fileLabel = tr.file ? ` (${tr.file})` : '';
      writeLine(
        `[${tr.status.toUpperCase()}] ${tr.name}${fileLabel} - ${tr.durationMs}ms`,
        { font: 'F2', size: 9, gap: 13 },
      );
      if (tr.errorMessage) {
        writeLine(`Error: ${tr.errorMessage}`, { size: 8.5, indent: 12, gray: 0.25 });
      }
    }
  }

  // Stack Traces
  if (data.stackTraces.length > 0) {
    writeSectionTitle(`4. Stack Traces (${data.stackTraces.length})`);
    for (const st of data.stackTraces) {
      writeLine(`${st.testName}: ${st.message}`, { font: 'F2', size: 9, gap: 13 });
      const rawLines = st.raw.split(/\r?\n/).slice(0, 12);
      for (const rawLine of rawLines) {
        writeLine(rawLine, { size: 8, indent: 12, gray: 0.3, gap: 11 });
      }
    }
  }

  // Issues
  writeSectionTitle(`5. Detected Issues (${data.issues.length})`);
  if (data.issues.length === 0) {
    writeLine('No issues recorded for this execution.', { gray: 0.4 });
  } else {
    for (const issue of data.issues) {
      const location = issue.filePath
        ? `${issue.filePath}${issue.lineStart ? `:${issue.lineStart}` : ''}`
        : 'N/A';
      writeLine(
        `[${issue.severity.toUpperCase()}] ${issue.title} (${issue.kind}, ${issue.status})`,
        { font: 'F2', size: 9, gap: 13 },
      );
      writeLine(`Location: ${location} | Category: ${issue.category} | Confidence: ${issue.confidence}`, {
        size: 8.5,
        indent: 12,
        gray: 0.3,
      });
      if (issue.remediation) {
        writeLine(`Remediation: ${issue.remediation}`, { size: 8.5, indent: 12, gray: 0.25 });
      }
    }
  }

  // Artifacts
  writeSectionTitle(`6. Artifacts (${data.artifacts.length})`);
  if (data.artifacts.length === 0) {
    writeLine('No artifacts stored for this execution.', { gray: 0.4 });
  } else {
    for (const artifact of data.artifacts) {
      writeLine(
        `- ${artifact.name} [${artifact.artifactType}] (${artifact.mimeType}, ${artifact.sizeBytes} bytes)`,
        { size: 8.5 },
      );
    }
  }

  // Logs tail
  writeSectionTitle(`7. Execution Logs (${data.logs.length} lines)`);
  if (data.logs.length === 0) {
    writeLine('No logs captured.', { gray: 0.4 });
  } else {
    const tail = data.logs.slice(-40);
    if (data.logs.length > tail.length) {
      writeLine(`... showing last ${tail.length} of ${data.logs.length} lines ...`, {
        size: 8,
        gray: 0.4,
      });
    }
    for (const line of tail) {
      writeLine(line, { size: 8, indent: 6, gap: 11, gray: 0.2 });
    }
  }

  // History
  if (data.history.length > 0) {
    writeSectionTitle(`8. Execution Audit History (${data.history.length})`);
    for (const event of data.history.slice(-20)) {
      writeLine(`${event.createdAt} [${event.eventType}/${event.status}] ${event.message}`, {
        size: 8,
        gray: 0.25,
        gap: 11,
      });
    }
  }

  if (currentPage.length > 0) {
    pages.push(currentPage);
  }
  if (pages.length === 0) {
    pages.push([]);
  }

  return buildPdfDocument(pages);
}
