/** The other side did not answer, or could not. The same thing is sent again later. */
export class UnreachableError extends Error {
  constructor(readonly answer: string | null = null) {
    super(answer ?? 'No answer');
  }
}

/** The other side said no. Sending it again changes nothing. */
export class RefusedError extends Error {
  constructor(
    /** Code under `connections.problems` in the interface. */
    readonly problem: string,
    /** Its own words, shown as they are. */
    readonly answer: string | null = null,
  ) {
    super(answer ?? problem);
  }
}

/** Something else has to be sent first. */
export class NotReadyError extends Error {
  constructor(readonly problem: string) {
    super(problem);
  }
}
