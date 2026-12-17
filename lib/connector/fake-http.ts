import type { Http } from "./http"

/** For tests: an HTTP client with only the calls a test answers; any other call fails the test. */
export function fakeHttp(parts: Partial<Http>): Http {
  const missing = (name: string) => async () => {
    throw new Error(`The test didn't expect ${name}.`)
  }
  return {
    getJson: parts.getJson ?? missing("getJson"),
    postJson: parts.postJson ?? missing("postJson"),
    delete: parts.delete ?? missing("delete"),
    getText: parts.getText ?? missing("getText"),
  }
}
