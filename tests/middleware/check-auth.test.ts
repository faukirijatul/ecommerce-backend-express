import jwt from "jsonwebtoken";

import { checkAuth } from "../../src/middleware/check-auth.js";
import {
  createMockRequest,
  createMockResponse,
  getLastJsonBody,
} from "../helpers/mockExpress.js";

jest.mock("../../src/models/user.model.js", () => ({
  __esModule: true,
  default: { findById: jest.fn() },
}));

// eslint-disable-next-line import/first
import User from "../../src/models/user.model.js";

const mockedFindById = User.findById as unknown as jest.Mock;

const USER_ID = "64b7f1a2c3d4e5f607182930";

const signAccessToken = (id = USER_ID) =>
  jwt.sign({ id }, process.env.JWT_SECRET as string, { expiresIn: "5m" });

const signRefreshToken = (id = USER_ID) =>
  jwt.sign({ id }, process.env.JWT_REFRESH_TOKEN_SECRET as string, {
    expiresIn: "30d",
  });

describe("middleware/checkAuth", () => {
  it("responds 401 when no auth cookies are present", async () => {
    const req = createMockRequest();
    const res = createMockResponse();
    const next = jest.fn();

    await checkAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(getLastJsonBody(res)).toEqual({
      success: false,
      message: "Unauthorized",
    });
  });

  it("attaches the user and calls next for a valid access token", async () => {
    const user = { _id: USER_ID, role: "admin" };
    mockedFindById.mockResolvedValue(user);

    const req = createMockRequest({ cookies: { token: signAccessToken() } });
    const res = createMockResponse();
    const next = jest.fn();

    await checkAuth(req, res, next);

    expect(mockedFindById).toHaveBeenCalledWith(USER_ID);
    expect(req.user).toEqual(user);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("responds 403 when the access token is invalid", async () => {
    const req = createMockRequest({ cookies: { token: "not-a-jwt" } });
    const res = createMockResponse();
    const next = jest.fn();

    await checkAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(getLastJsonBody(res)).toMatchObject({
      success: false,
      message: "Invalid token",
    });
  });

  it("responds 401 when the token is valid but the user no longer exists", async () => {
    mockedFindById.mockResolvedValue(null);

    const req = createMockRequest({ cookies: { token: signAccessToken() } });
    const res = createMockResponse();
    const next = jest.fn();

    await checkAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("refreshes the access token when only a refresh token is provided", async () => {
    const user = { _id: USER_ID, role: "user" };
    mockedFindById.mockResolvedValue(user);

    const req = createMockRequest({
      cookies: { refreshToken: signRefreshToken() },
    });
    const res = createMockResponse();
    const next = jest.fn();

    await checkAuth(req, res, next);

    expect(req.user).toEqual(user);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.cookie).toHaveBeenCalledWith(
      "token",
      expect.any(String),
      expect.any(Object)
    );
  });

  it("responds 403 when the refresh token is invalid", async () => {
    const req = createMockRequest({ cookies: { refreshToken: "invalid" } });
    const res = createMockResponse();
    const next = jest.fn();

    await checkAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("prefers the access token when both cookies are sent", async () => {
    mockedFindById.mockResolvedValue({ _id: USER_ID, role: "user" });

    const req = createMockRequest({
      cookies: { token: signAccessToken(), refreshToken: signRefreshToken() },
    });
    const res = createMockResponse();
    const next = jest.fn();

    await checkAuth(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    // Access-token flow must not mint new cookies.
    expect(res.cookie).not.toHaveBeenCalled();
  });
});
