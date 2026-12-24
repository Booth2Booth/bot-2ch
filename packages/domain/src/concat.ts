/** The chunks as one. When only one of them holds anything, it is handed on as it is: a long file must not be copied. */
export const concat = (chunks: readonly Uint8Array[]): Uint8Array => {
  const [only, ...rest] = chunks.filter((chunk) => chunk.length > 0);
  if (only !== undefined && rest.length === 0) return only;
  const joined = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at = at + chunk.length;
  }
  return joined;
};
