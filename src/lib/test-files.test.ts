import { describe, expect, it } from "vitest"
import { isTestFile } from "./test-files"

const all = (paths: string[], is: boolean) => paths.filter((p) => isTestFile(p) !== is)

describe("test files", () => {
  it("knows them by name, each language its own way", () => {
    expect(
      all(["src/lib/tree.test.ts", "a.spec.tsx", "web/login.e2e.ts", "a.cy.js", "pkg/user_test.go", "test_user.py", "conftest.py", "user_spec.rb", "src/parser/tests.rs", "app/UserTest.java", "UserTests.swift", "ui/__snapshots__/a.test.ts.snap"], true),
    ).toEqual([])
  })

  it("knows them by the folder they're in, helpers and data included", () => {
    expect(all(["tests/helpers.ts", "test/data.json", "src/lib/__tests__/setup.ts", "e2e/login.ts", "test/fixtures/a.html", "app/src/androidTest/java/A.kt", "App/AppTests/Helper.swift", "spec/support/db.rb"], true)).toEqual([])
  })

  it("leaves everything else alone, however close its name", () => {
    expect(all(["docs/specs/how-to-tests.md", "spec/openapi.yaml", "api.spec.yaml", "src/Latest.java", "src/contest.py", "src/latest.ts", "src/attestation/index.ts", "vitest.config.ts", "src/lib/test-files.ts", "protest/a.ts"], false)).toEqual([])
  })
})
