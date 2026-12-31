/**
 * Generates a deterministic unified diff patch for human review.
 * Never writes to or merges into the repository directly.
 */
export function generateUnifiedReviewPatch(
  filePath: string,
  originalContent: string,
  proposedContent: string,
): string {
  const normalizedPath = filePath.replace(/^\/+/, '');
  const oldLines = originalContent.length === 0 ? [] : originalContent.replace(/\r\n/g, '\n').split('\n');
  const newLines = proposedContent.length === 0 ? [] : proposedContent.replace(/\r\n/g, '\n').split('\n');

  const lines: string[] = [
    `--- a/${normalizedPath}`,
    `+++ b/${normalizedPath}`,
    `@@ -1,${oldLines.length} +1,${newLines.length} @@`,
  ];

  const maxLen = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < maxLen; i += 1) {
    const oldLine = oldLines[i];
    const newLine = newLines[i];
    if (oldLine === newLine) {
      if (oldLine !== undefined) {
        lines.push(` ${oldLine}`);
      }
    } else {
      if (oldLine !== undefined) {
        lines.push(`-${oldLine}`);
      }
      if (newLine !== undefined) {
        lines.push(`+${newLine}`);
      }
    }
  }

  return lines.join('\n');
}
