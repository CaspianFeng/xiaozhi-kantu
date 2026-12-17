import React, { useEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { AppSettings, FileEntry } from '../types';
import { renderPdfThumbnailDataUrl } from '../utils/pdfRenderer';

interface FilmstripProps {
  files: FileEntry[];
  activeIndex: number;
  sortBy: AppSettings['sortBy'];
  sortOrder: AppSettings['sortOrder'];
  onSelect: (index: number) => void;
  onChangeSort: (sortBy: AppSettings['sortBy']) => void;
}

// Shared IntersectionObserver across all Filmstrip items (avoids N observers for large folders)
const observerCallbacks = new WeakMap<Element, () => void>();
let sharedObserver: IntersectionObserver | null = null;
function getSharedObserver(): IntersectionObserver {
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const cb = observerCallbacks.get(entry.target);
            if (cb) {
              observerCallbacks.delete(entry.target);
              sharedObserver?.unobserve(entry.target);
              cb();
            }
          }
        }
      },
      { rootMargin: '260px' }
    );
  }
  return sharedObserver;
}

const ThumbItem: React.FC<{
  file: FileEntry;
  index: number;
  active: boolean;
  onSelect: (idx: number) => void;
}> = React.memo(({ file, index, active, onSelect }) => {
  const itemRef = useRef<HTMLDivElement>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    const el = itemRef.current;
    if (!el) return;
    let cancelled = false;
    setThumbUrl(null);

    const loadThumb = () => {
      window.kantu
        .getThumbnail(file.path, 150)
        .then(async (url) => {
          if (cancelled) return;
          if (url) {
            setThumbUrl(url);
          } else if (file.ext === '.pdf' || file.ext === '.ai') {
            const pdfThumb = await renderPdfThumbnailDataUrl(file.path, 160);
            if (!cancelled && pdfThumb) setThumbUrl(pdfThumb);
          }
        })
        .catch(() => {
          // ignore thumbnail error cleanly
        });
    };

    const obs = getSharedObserver();
    observerCallbacks.set(el, loadThumb);
    obs.observe(el);

    return () => {
      cancelled = true;
      observerCallbacks.delete(el);
      obs.unobserve(el);
    };
  }, [file.path, file.ext]);

  useEffect(() => {
    if (active && itemRef.current) {
      itemRef.current.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [active]);

  return (
    <div
      ref={itemRef}
      className={`thumb-card ${active ? 'active' : ''}`}
      onClick={() => onSelect(index)}
      title={file.name}
    >
      {thumbUrl ? (
        <img src={thumbUrl} alt={file.name} loading="lazy" />
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 3,
            color: 'var(--text-muted)',
            padding: 4,
          }}
        >
          <FileText size={20} />
          <span
            style={{
              fontSize: 9.5,
              maxWidth: 62,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {file.name}
          </span>
        </div>
      )}
      <span className="thumb-ext-badge">{file.ext.replace('.', '')}</span>
    </div>
  );
});

export const Filmstrip: React.FC<FilmstripProps> = ({
  files,
  activeIndex,
  sortBy,
  sortOrder,
  onSelect,
  onChangeSort,
}) => {
  if (files.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
      <div className="filmstrip-header">
        <span>共 {files.length} 项</span>
        <div className="apple-segmented" style={{ padding: 2 }}>
          {(
            [
              { id: 'name', label: '名称' },
              { id: 'mtime', label: '时间' },
              { id: 'size', label: '大小' },
              { id: 'ext', label: '类型' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              className={`apple-seg-item ${sortBy === s.id ? 'active' : ''}`}
              style={{ height: 20, padding: '0 8px', fontSize: 11 }}
              onClick={() => onChangeSort(s.id)}
            >
              {s.label}
              {sortBy === s.id ? (sortOrder === 'asc' ? ' ↑' : ' ↓') : ''}
            </button>
          ))}
        </div>
      </div>

      <div className="filmstrip">
        {files.map((f, idx) => (
          <ThumbItem key={f.path} file={f} index={idx} active={idx === activeIndex} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );
};
