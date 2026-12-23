// The art of public/favicon.svg without its tile, inlined: a render must not depend on another asset read.
const MARK_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">',
  '<path d="M8 3.5h16a4.5 4.5 0 0 1 4.5 4.5v10a4.5 4.5 0 0 1-4.5 4.5H14.5l-6 5.5v-5.5H8A4.5 4.5 0 0 1 3.5 18V8A4.5 4.5 0 0 1 8 3.5z" fill="none" stroke="#ebe6da" stroke-width="3" stroke-linejoin="round"/>',
  '<path d="M10 10h4v6h-4zM18 10h4v6h-4z" fill="#7fd6a8"/>',
  '</svg>',
].join('');

export const SITE_MARK = `data:image/svg+xml;utf8,${encodeURIComponent(MARK_SVG)}`;
