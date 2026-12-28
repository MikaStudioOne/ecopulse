import type { ReactNode } from 'react';

/** Le détail reste disponible, mais fermé : l'écran ne montre que l'essentiel. */
export default function More({ label, children, card = false }: { label: string; children: ReactNode; card?: boolean }) {
  return (
    <details className={card ? 'card more' : 'more'}>
      <summary>{label}</summary>
      <div className="more-body">{children}</div>
    </details>
  );
}
