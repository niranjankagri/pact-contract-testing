// Reorders: products the warehouse must buy more of.

export interface Reorder {
  productId: number;
  requestedAt: Date;
}

/** In memory for the demo. At most one open reorder per product, however often it runs out. */
export class ReorderQueue {
  private readonly open = new Map<number, Reorder>();

  request(productId: number, requestedAt: Date): void {
    if (!this.open.has(productId)) this.open.set(productId, { productId, requestedAt });
  }

  all(): Reorder[] {
    return [...this.open.values()];
  }
}
