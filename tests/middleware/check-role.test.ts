import { checkRole } from "../../src/middleware/check-role.js";
import { createMockRequest, createMockResponse } from "../helpers/mockExpress.js";

describe("middleware/checkRole", () => {
  it("calls next when the user role matches", () => {
    const req = createMockRequest({
      user: { _id: "1", role: "admin" },
    } as never);
    const res = createMockResponse();
    const next = jest.fn();

    checkRole("admin")(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("responds 403 when the request has no authenticated user", () => {
    const req = createMockRequest();
    const res = createMockResponse();
    const next = jest.fn();

    checkRole("admin")(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: "Unauthorized",
    });
  });

  it("responds 403 when the user has a different role", () => {
    const req = createMockRequest({
      user: { _id: "1", role: "user" },
    } as never);
    const res = createMockResponse();
    const next = jest.fn();

    checkRole("admin")(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
