import test from "node:test";
import assert from "node:assert/strict";
import { safeEntryId, signCloudinary, userPhotoPrefix } from "./_cloudinary.js";

test("Cloudinary signatures use sorted parameters and the account secret", () => {
  assert.equal(
    signCloudinary({ timestamp: 1315060510, public_id: "sample_image" }, "abcd"),
    "b4ad47fb4e25c7bf5f92a20089f9db59bc302313"
  );
});

test("photo prefixes are stable without exposing the Firebase user id", () => {
  const prefix = userPhotoPrefix("private-firebase-user-id");
  assert.match(prefix, /^catalog-your-minis\/[a-f0-9]{24}\/$/);
  assert.doesNotMatch(prefix, /private-firebase-user-id/);
});

test("entry ids reject path separators and unexpected characters", () => {
  assert.equal(safeEntryId("entry_123-test"), "entry_123-test");
  assert.equal(safeEntryId("../another-user/photo"), "");
  assert.equal(safeEntryId("entry with spaces"), "");
});
