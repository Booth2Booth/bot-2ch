/** Texts of `svg` that reach outside its viewBox by more than half a unit. */
export const textsOutside = (svg: Element): readonly string[] => {
  if (!(svg instanceof SVGSVGElement)) throw new Error('not an <svg>');
  const { x, y, width, height } = svg.viewBox.baseVal;
  return [...svg.querySelectorAll('text')].flatMap((text) => {
    const box = text.getBBox();
    const inside = box.x >= x - 0.5 && box.y >= y - 0.5 && box.x + box.width <= x + width + 0.5 && box.y + box.height <= y + height + 0.5;
    return inside ? [] : [text.textContent ?? ''];
  });
};
