// Flush inline text at block and image boundaries, preserving reading order.
export function walkContent(root: Element, emit: (text: string, heading: boolean, styled: boolean) => void,
  image: (element: Element) => void, section?: () => void) {
  let pending = '';
  let whollyStyled = true;
  function flush() {
    const text = pending.replace(/\s+/g, ' ').trim();
    if (text) emit(text, false, whollyStyled);
    whollyStyled = true;
    pending = '';
  }
  function visit(node: Node, styled = false) {
    if (node.nodeType === 3) {
      pending += node.textContent;
      if (!styled && node.textContent?.trim()) whollyStyled = false;
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.localName.toLowerCase();
    if (['script', 'style', 'binary', 'description', 'head', 'nav'].includes(tag)) return;
    if (tag === 'image' || tag === 'img') {
      flush();
      image(el);
      return;
    }
    if (['title', 'subtitle', 'h1', 'h2'].includes(tag)) {
      flush();
      const parts = tag === 'title' ? Array.from(el.querySelectorAll('p'), p => (p.textContent || '').trim()).filter(Boolean) : [];
      const title = parts.length ? parts.reduce((a, b) => a + (/[.!?:;,—–-]$/.test(a) ? ' ' : '. ') + b) : el.textContent;
      const text = title?.replace(/\s+/g, ' ').trim();
      if (text) emit(text, true, false);
      return;
    }
    const block = /^(p|section|div|article|blockquote|br|li|h[3-6]|v|text-author|tr|figure|figcaption)$/.test(tag);
    if (block) flush();
    if (tag === 'section') section?.();
    const inlineStyle = styled || tag === 'strong' || tag === 'emphasis';
    el.childNodes.forEach(child => visit(child, inlineStyle));
    if (block) flush();
  }
  visit(root);
  flush();
}
