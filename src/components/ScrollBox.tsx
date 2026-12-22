import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface ScrollBoxProps {
  // Names the box for screen readers while it is a tab stop: say which table it holds.
  label: string;
  className?: string;
  children: ReactNode;
}

// A box whose table can be wider than the screen (#56). The keyboard can only scroll what it can
// focus, so while the content is wider than the box, the box is a tab stop (a region named after
// its table) and the arrow keys scroll it. When everything fits, it is a plain box and adds no
// tab stop.
function ScrollBox({ label, className = 'relative overflow-x-auto', children }: ScrollBoxProps) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    // The observer reports once when it starts, then on every change of the box or its table.
    const observer = new ResizeObserver(() => setScrolls(element.scrollWidth > element.clientWidth));
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className={className} {...(scrolls ? { tabIndex: 0, role: 'region', 'aria-label': label } : {})}>
      {children}
    </div>
  );
}

export default ScrollBox;
