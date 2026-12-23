/** A Map of at most `max` entries: a new one takes the place of the entry read or written the longest ago. */
export class BoundedCache<K, V> extends Map<K, V> {
  constructor(readonly max: number) {
    super();
  }

  override get(key: K): V | undefined {
    const value = super.get(key);
    if (value !== undefined) this.#putLast(key, value);
    return value;
  }

  override set(key: K, value: V): this {
    this.#putLast(key, value);
    // A Map iterates in insertion order, so its first key is the oldest.
    for (const oldest of this.keys()) {
      if (this.size <= this.max) break;
      this.delete(oldest);
    }
    return this;
  }

  #putLast(key: K, value: V): void {
    this.delete(key);
    super.set(key, value);
  }
}
