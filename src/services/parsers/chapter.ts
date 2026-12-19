export const chapterRegex = /^(?:(?:глава|розділ|том|часть|частина|chapter|act|акт|эпизод|інтерлюдія|интерлюдия)[\s.:_–—-]*(?:\d+|[IVXLCDM]+)(?=$|[\s.:_–—-])|(?:пролог|эпилог|епілог|prologue|epilogue|інтерлюдія|интерлюдия)(?:$|\s*[:–—-]))/i;

// Flush inline text at block and image boundaries, preserving reading order.
export function walkContent(root: Element, emit: (text: string, heading: boolean) => void,
  image: (element: Element) => void, section?: () => void) {
  let pending = '';
  function flush() {
    const text = pending.replace(/\s+/g, ' ').trim();
    if (text) emit(text, false);
    pending = '';
  }
  function visit(node: Node) {
    if (node.nodeType === 3) {
      pending += node.textContent;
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
      const text = el.textContent?.replace(/\s+/g, ' ').trim();
      if (text) emit(text, true);
      return;
    }
    const block = /^(p|section|div|article|blockquote|br|li|h[3-6]|v|tr|figure|figcaption)$/.test(tag);
    if (block) flush();
    if (tag === 'section') section?.();
    el.childNodes.forEach(visit);
    if (block) flush();
  }
  visit(root);
  flush();
}
