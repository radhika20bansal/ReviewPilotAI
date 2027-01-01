import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decryptSecret, encryptSecret, hashToken, tokensMatch } from "./crypto.service.js";

describe("crypto.service", () => {
  it("encrypts and decrypts secrets without storing plaintext", () => {
    const encrypted = encryptSecret("gho_secret_token");

    assert.equal(encrypted.includes("gho_secret_token"), false);
    assert.equal(decryptSecret(encrypted), "gho_secret_token");
  });

  it("compares token hashes in constant time", () => {
    const token = "session-token";
    assert.equal(tokensMatch(token, hashToken(token)), true);
    assert.equal(tokensMatch("other-token", hashToken(token)), false);
  });
});
