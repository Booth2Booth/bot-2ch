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

/** Pairs of texts of `svg` that touch each other. */
export const overlappingTexts = (svg: Element): readonly string[] => {
  const boxes = [...svg.querySelectorAll('text')].map((text) => ({ text: text.textContent ?? '', box: text.getBBox() }));
  return boxes.flatMap(({ text, box }, index) =>
    boxes
      .slice(index + 1)
      .filter(({ box: other }) => box.x < other.x + other.width && other.x < box.x + box.width && box.y < other.y + other.height && other.y < box.y + box.height)
      .map((other) => `${text} | ${other.text}`),
  );
};
