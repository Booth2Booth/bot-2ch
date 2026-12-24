/** `length` bytes as Latin-1 text, or '' past the end. */
export const textAt = (bytes: Uint8Array, offset: number, length: number): string => {
  const slice = bytes.subarray(offset, offset + length);
  return slice.length === length ? String.fromCharCode(...slice) : '';
};

export const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
