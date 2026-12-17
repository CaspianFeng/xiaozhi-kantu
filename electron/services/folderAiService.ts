import { app } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface FolderIndexItem {
  filePath: string;
  fileName: string;
  mtime: number;
  ocrText: string;
  aiSummary: string;
  tags: string[];
}

export interface OrganizeOperation {
  oldPath: string;
  newName: string;
  subfolder?: string;
}

export interface OrganizeUndoRecord {
  fromPath: string;
  toPath: string;
}

function getIndexFile(directory: string): string {
  const dir = path.join(app.getPath('userData'), 'search-index');
  fs.mkdirSync(dir, { recursive: true });
  const hash = crypto.createHash('md5').update(path.resolve(directory).toLowerCase()).digest('hex');
  return path.join(dir, `${hash}.json`);
}

export function loadFolderIndex(directory: string): Record<string, FolderIndexItem> {
  try {
    const file = getIndexFile(directory);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFolderIndex(directory: string, indexMap: Record<string, FolderIndexItem>): boolean {
  const file = getIndexFile(directory);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(indexMap, null, 2), 'utf-8');
  fs.renameSync(tmp, file);
  return true;
}

function sanitizeFileSegment(seg: string): string {
  return seg
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function executeBatchOrganize(operations: OrganizeOperation[]): {
  applied: number;
  skipped: number;
  undoRecords: OrganizeUndoRecord[];
  errors: string[];
} {
  let applied = 0;
  let skipped = 0;
  const undoRecords: OrganizeUndoRecord[] = [];
  const errors: string[] = [];

  for (const op of operations) {
    try {
      if (!op.oldPath || !fs.existsSync(op.oldPath)) {
        skipped++;
        continue;
      }
      const origDir = path.dirname(op.oldPath);
      const origExt = path.extname(op.oldPath);
      const cleanNameBase = sanitizeFileSegment(op.newName.replace(/\.[^/.]+$/, ''));
      if (!cleanNameBase) {
        skipped++;
        continue;
      }
      const targetDir = op.subfolder?.trim()
        ? path.join(origDir, sanitizeFileSegment(op.subfolder))
        : origDir;
      fs.mkdirSync(targetDir, { recursive: true });

      let targetPath = path.join(targetDir, `${cleanNameBase}${origExt}`);
      if (path.resolve(targetPath).toLowerCase() === path.resolve(op.oldPath).toLowerCase()) {
        skipped++;
        continue;
      }
      // Avoid overwriting existing file by appending numeric suffix
      let counter = 2;
      while (fs.existsSync(targetPath)) {
        targetPath = path.join(targetDir, `${cleanNameBase}_${counter++}${origExt}`);
      }

      fs.renameSync(op.oldPath, targetPath);
      undoRecords.push({ fromPath: op.oldPath, toPath: targetPath });
      applied++;
    } catch (err: any) {
      errors.push(`${path.basename(op.oldPath)}: ${err?.message || err}`);
    }
  }

  return { applied, skipped, undoRecords, errors };
}

export function undoBatchOrganize(undoRecords: OrganizeUndoRecord[]): { restored: number; errors: string[] } {
  let restored = 0;
  const errors: string[] = [];
  // Reverse order for clean undo
  for (let i = undoRecords.length - 1; i >= 0; i--) {
    const rec = undoRecords[i];
    try {
      if (fs.existsSync(rec.toPath) && !fs.existsSync(rec.fromPath)) {
        fs.mkdirSync(path.dirname(rec.fromPath), { recursive: true });
        fs.renameSync(rec.toPath, rec.fromPath);
        restored++;
      }
    } catch (err: any) {
      errors.push(err?.message || String(err));
    }
  }
  return { restored, errors };
}

export function writeTextFileWithBom(outputPath: string, content: string, withUtf8Bom = false): { size: number } {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const payload = withUtf8Bom ? '\uFEFF' + content : content;
  fs.writeFileSync(outputPath, payload, 'utf-8');
  return { size: fs.statSync(outputPath).size };
}
