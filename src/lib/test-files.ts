// Which files are tests, by their paths: what the changes list can leave out, and the flask in the
// file icons. Hiding a file that isn't a test is worse than showing one that is, so a name or a
// folder counts only where it is a language's or a test tool's own convention.

/** `a.test.ts`, `a_test.go`, `test_a.py`, `FooTests.swift`, `a.test.ts.snap`. Case matters: `Latest.java` isn't one. */
const NAMES = [
  /\.(?:test|spec|e2e|e2e-spec|cy|test-d)\.[cm]?[jt]sx?$/,
  /_test\.(?:go|py|rb|rs|exs|dart|c|cc|cpp)$/,
  /^test_.*\.(?:py|rb|c|cc|cpp)$/,
  /^(?:conftest\.py|test_helper\.(?:rb|exs)|tests?\.rs)$/,
  /_spec\.rb$/,
  /[a-z0-9](?:Tests?|TestCase|Spec)\.(?:java|kt|swift|cs|scala|groovy|php|mm?)$/,
  /\.snap$/,
]

/** A folder that holds tests and what they need. Not `specs`: that is where design documents live. */
const FOLDER = /^(?:tests?|__(?:tests|mocks|snapshots|fixtures)__|e2e|fixtures|testdata|androidTest|\w+Tests)$/

export const isTestName = (name: string) => NAMES.some((re) => re.test(name))

export function isTestFile(path: string): boolean {
  const folders = path.split("/")
  const name = folders.pop() ?? path
  // RSpec keeps its helpers beside the specs; elsewhere a `spec` folder may well be documents.
  return isTestName(name) || folders.some((f) => FOLDER.test(f) || (f === "spec" && name.endsWith(".rb")))
}
