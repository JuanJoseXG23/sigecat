/** Error con el código HTTP y el mensaje, en español, que ve el funcionario. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
