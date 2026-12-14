// The warehouse's pick list: units to take off the shelf for reservations.

export interface PickLine {
  reservationId: string;
  productId: number;
  quantity: number;
  /** After this time the checkout may not have ordered; the line can be dropped. */
  pickBy: Date;
}

/** In memory for the demo; a real worker would write to its database. */
export class PickList {
  private readonly lines = new Map<string, PickLine>();

  /** One line per reservation: adding the same reservation again changes nothing. */
  add(line: PickLine): void {
    if (!this.lines.has(line.reservationId)) this.lines.set(line.reservationId, line);
  }

  all(): PickLine[] {
    return [...this.lines.values()];
  }
}
