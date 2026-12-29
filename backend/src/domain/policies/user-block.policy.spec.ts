import {
  AccessTokenUnauthorizedException,
  CannotBlockSelfException,
} from "../exceptions/domain.exception";
import { assertValidBlockPair } from "./user-block.policy";

describe("user-block.policy", () => {
  it("allows distinct non-empty blocker and blocked user IDs", () => {
    expect(() =>
      assertValidBlockPair(
        "550e8400-e29b-41d4-a716-446655440000",
        "550e8400-e29b-41d4-a716-446655440001",
      ),
    ).not.toThrow();
  });

  it("rejects self-blocking with CannotBlockSelfException", () => {
    expect(() =>
      assertValidBlockPair(
        "550e8400-e29b-41d4-a716-446655440000",
        " 550e8400-e29b-41d4-a716-446655440000 ",
      ),
    ).toThrow(CannotBlockSelfException);
  });

  it("rejects missing blocker user ID with AccessTokenUnauthorizedException", () => {
    expect(() =>
      assertValidBlockPair("   ", "550e8400-e29b-41d4-a716-446655440001"),
    ).toThrow(AccessTokenUnauthorizedException);
  });
});
