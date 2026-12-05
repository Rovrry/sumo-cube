export function scanContentForPii(content: string, relativePath: string): string[]
export function scanRepository(rootDir: string): { fileCount: number; violations: string[] }
