/** Up to `length` bytes as Latin-1 text: shorter past the end, so it never equals a name of that length. */
export const textAt = (bytes: Uint8Array, offset: number, length: number): string => String.fromCharCode(...bytes.subarray(offset, offset + length));

export const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
