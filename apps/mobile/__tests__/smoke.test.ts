import fs from 'node:fs';
import path from 'node:path';

import type { TimeBlock } from '@/domain/scheduler/types';

const FORBIDDEN_IMPORTS = [
  'react',
  'react-native',
  'expo',
  'expo-sqlite',
  'expo-notifications',
  '@react-native-community/netinfo',
];

function collectTypeScriptFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTypeScriptFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }

  return files;
}

describe('Phase 1 smoke tests', () => {
  it('verifies TimeBlock domain model shape', () => {
    const block: TimeBlock = {
      id: 'block-1',
      taskId: 'task-1',
      title: 'Deep Work',
      dateIso: '2026-12-01',
      range: { startMinute: 540, endMinute: 600 },
      status: 'planned',
    };

    expect(block.range.endMinute - block.range.startMinute).toBe(60);
  });

  it('ensures src/domain/scheduler/ has no React, React Native, Expo, SQLite, or notification imports', () => {
    const schedulerDir = path.resolve(__dirname, '../src/domain/scheduler');
    const files = collectTypeScriptFiles(schedulerDir);

    expect(files.length).toBeGreaterThan(0);

    const importRegex = /(?:from\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\))/g;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;

      while ((match = importRegex.exec(content)) !== null) {
        const moduleName = match[1] ?? match[2] ?? '';
        const isForbidden = FORBIDDEN_IMPORTS.some(
          (forbidden) => moduleName === forbidden || moduleName.startsWith(`${forbidden}/`),
        );

        expect({ file, moduleName, isForbidden }).toEqual({
          file,
          moduleName,
          isForbidden: false,
        });
      }
    }
  });
});
