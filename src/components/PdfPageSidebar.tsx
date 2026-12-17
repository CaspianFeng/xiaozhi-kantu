import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { renderPdfPageToCanvas } from '../utils/pdfRenderer';

interface PdfPageSidebarProps {
  pdfUrl: string;
  pageCount: number;
  activePage: number;
  onSelectPage: (idx: number) => void;
  onClose: () => void;
}

const PageThumb: React.FC<{
  pdfUrl: string;
  pageIdx: number;
  active: boolean;
  onClick: () => void;
}> = React.memo(({ pdfUrl, pageIdx, active, onClick }) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    const el = btnRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [pdfUrl, pageIdx]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    renderPdfPageToCanvas(pdfUrl, pageIdx, 0.35)
      .then(({ canvas }) => {
        if (!cancelled) setSrc(canvas.toDataURL('image/webp', 0.78));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, pdfUrl, pageIdx]);

  return (
    <button
      ref={btnRef}
      onClick={onClick}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        padding: 6,
        borderRadius: 8,
        border: active ? '2px solid var(--accent)' : '1px solid var(--border)',
        background: active ? 'var(--bg-active)' : 'var(--bg-surface-2)',
        width: '100%',
      }}
    >
      <div
        style={{
          width: '100%',
          height: 112,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-canvas)',
          borderRadius: 4,
          overflow: 'hidden',
        }}
      >
        {src ? (
          <img src={src} alt={`Page ${pageIdx + 1}`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        ) : (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>加载中...</span>
        )}
      </div>
      <span style={{ fontSize: 11, color: active ? 'var(--accent-text)' : 'var(--text-secondary)', fontWeight: active ? 700 : 500 }}>
        第 {pageIdx + 1} 页
      </span>
    </button>
  );
});

export const PdfPageSidebar: React.FC<PdfPageSidebarProps> = ({
  pdfUrl,
  pageCount,
  activePage,
  onSelectPage,
  onClose,
}) => {
  const maxShown = Math.min(pageCount, 80);

  return (
    <aside
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 152,
        background: 'var(--bg-surface)',
        borderRight: '1px solid var(--border-strong)',
        zIndex: 28,
        display: 'flex',
        flexDirection: 'column',
        boxShadow: 'var(--shadow-md)',
      }}
    >
      <div
        style={{
          padding: '8px 10px',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        <span>页面目录 ({pageCount})</span>
        <button className="tb-btn" style={{ height: 22, padding: '0 4px' }} onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {Array.from({ length: maxShown }, (_, idx) => (
          <PageThumb
            key={`${pdfUrl}_${idx}`}
            pdfUrl={pdfUrl}
            pageIdx={idx}
            active={idx === activePage}
            onClick={() => onSelectPage(idx)}
          />
        ))}
        {pageCount > maxShown && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', padding: 6 }}>
            仅预览前 {maxShown} 页，可使用顶部翻页浏览后续页面
          </div>
        )}
      </div>
    </aside>
  );
};
