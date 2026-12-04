import jwt from "jsonwebtoken";
import type { HydratedDocument } from "mongoose";

import type { IUser } from "../../src/types/index.js";
import { createToken, removeToken } from "../../src/utils/jwt.js";
import { createMockResponse } from "../helpers/mockExpress.js";

const createUser = (id = "64b7f1a2c3d4e5f607182930"): HydratedDocument<IUser> =>
  ({ _id: { toString: () => id } } as unknown as HydratedDocument<IUser>);

describe("utils/jwt", () => {
  describe("createToken", () => {
    it("sets an access token and a refresh token cookie", () => {
      const res = createMockResponse();
      const user = createUser();

      createToken(user, res);

      expect(res.cookie).toHaveBeenCalledTimes(2);
      expect(res.cookie).toHaveBeenNthCalledWith(
        1,
        "token",
        expect.any(String),
        expect.objectContaining({ maxAge: 5 * 60 * 1000 })
      );
      expect(res.cookie).toHaveBeenNthCalledWith(
        2,
        "refreshToken",
        expect.any(String),
        expect.objectContaining({ maxAge: 30 * 24 * 60 * 60 * 1000 })
      );
    });

    it("signs the user id inside both tokens with the right secrets", () => {
      const res = createMockResponse();
      const user = createUser("aaaaaaaaaaaaaaaaaaaaaaaa");

      createToken(user, res);

      const accessToken = res.cookie.mock.calls[0][1] as string;
      const refreshToken = res.cookie.mock.calls[1][1] as string;

      expect(
        jwt.verify(accessToken, process.env.JWT_SECRET as string)
      ).toMatchObject({ id: "aaaaaaaaaaaaaaaaaaaaaaaa" });
      expect(
        jwt.verify(
          refreshToken,
          process.env.JWT_REFRESH_TOKEN_SECRET as string
        )
      ).toMatchObject({ id: "aaaaaaaaaaaaaaaaaaaaaaaa" });
    });

    it("uses non secure cookies outside production", () => {
      const res = createMockResponse();

      createToken(createUser(), res);

      expect(res.cookie).toHaveBeenCalledWith(
        "token",
        expect.any(String),
        expect.objectContaining({
          httpOnly: false,
          secure: false,
          sameSite: "lax",
          path: "/",
        })
      );
    });
  });

  describe("removeToken", () => {
    it("clears both auth cookies", () => {
      const res = createMockResponse();

      removeToken(res);

      expect(res.clearCookie).toHaveBeenCalledTimes(2);
      expect(res.clearCookie).toHaveBeenNthCalledWith(
        1,
        "token",
        expect.any(Object)
      );
      expect(res.clearCookie).toHaveBeenNthCalledWith(
        2,
        "refreshToken",
        expect.any(Object)
      );
    });
  });
});
