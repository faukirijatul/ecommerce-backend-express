import * as userController from "../../src/controllers/user.controller.js";
import {
  createMockRequest,
  createMockResponse,
  getLastJsonBody,
} from "../helpers/mockExpress.js";

jest.mock("../../src/models/user.model.js", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    create: jest.fn(),
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
  },
}));

jest.mock("bcrypt", () => ({
  __esModule: true,
  default: { hash: jest.fn(), compare: jest.fn() },
}));

// eslint-disable-next-line import/first
import User from "../../src/models/user.model.js";
// eslint-disable-next-line import/first
import bcrypt from "bcrypt";

const mockedFindOne = User.findOne as unknown as jest.Mock;
const mockedCreate = User.create as unknown as jest.Mock;
const mockedFindById = User.findById as unknown as jest.Mock;
const mockedFindByIdAndUpdate = User.findByIdAndUpdate as unknown as jest.Mock;
const mockedHash = bcrypt.hash as unknown as jest.Mock;
const mockedCompare = bcrypt.compare as unknown as jest.Mock;

const USER_ID = "64b7f1a2c3d4e5f607182930";

beforeEach(() => {
  mockedFindOne.mockReset();
  mockedCreate.mockReset();
  mockedFindById.mockReset();
  mockedFindByIdAndUpdate.mockReset();
  mockedHash.mockReset();
  mockedCompare.mockReset();
});

describe("controllers/user.controller", () => {
  describe("register", () => {
    it("responds 400 when the email is already registered", async () => {
      mockedFindOne.mockResolvedValue({ _id: USER_ID });

      const req = createMockRequest({
        body: { name: "Budi", email: "budi@test.com", password: "password123" },
      });
      const res = createMockResponse();

      await userController.register(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toEqual({
        success: false,
        message: "User already exists",
      });
    });

    it("responds 400 for an invalid email address", async () => {
      mockedFindOne.mockResolvedValue(null);

      const req = createMockRequest({
        body: { name: "Budi", email: "not-an-email", password: "password123" },
      });
      const res = createMockResponse();

      await userController.register(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Invalid email address",
      });
    });

    it("responds 400 when the password is too short", async () => {
      mockedFindOne.mockResolvedValue(null);

      const req = createMockRequest({
        body: { name: "Budi", email: "budi@test.com", password: "short" },
      });
      const res = createMockResponse();

      await userController.register(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Password must be at least 8 characters",
      });
    });

    it("hashes the password and never returns it", async () => {
      mockedFindOne.mockResolvedValue(null);
      mockedHash.mockResolvedValue("hashed-password");
      mockedCreate.mockResolvedValue({
        toObject: () => ({
          _id: USER_ID,
          name: "Budi",
          email: "budi@test.com",
          password: "hashed-password",
        }),
      });

      const req = createMockRequest({
        body: { name: "Budi", email: "budi@test.com", password: "password123" },
      });
      const res = createMockResponse();

      await userController.register(req, res, jest.fn());

      expect(mockedHash).toHaveBeenCalledWith("password123", 10);
      expect(mockedCreate).toHaveBeenCalledWith({
        name: "Budi",
        email: "budi@test.com",
        password: "hashed-password",
      });
      expect(res.status).toHaveBeenCalledWith(201);

      const body = getLastJsonBody<{ user: Record<string, unknown> }>(res);
      expect(body.user).not.toHaveProperty("password");
      expect(body.user).toMatchObject({ email: "budi@test.com" });
    });
  });

  describe("login", () => {
    it("responds 400 when the user does not exist", async () => {
      mockedFindOne.mockResolvedValue(null);

      const req = createMockRequest({
        body: { email: "budi@test.com", password: "password123" },
      });
      const res = createMockResponse();

      await userController.login(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Invalid email or password",
      });
    });

    it("responds 400 when the password does not match", async () => {
      mockedFindOne.mockResolvedValue({
        _id: USER_ID,
        password: "hashed-password",
      });
      mockedCompare.mockResolvedValue(false);

      const req = createMockRequest({
        body: { email: "budi@test.com", password: "wrong-password" },
      });
      const res = createMockResponse();

      await userController.login(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it("sets the auth cookies on a successful login", async () => {
      mockedFindOne.mockResolvedValue({
        _id: { toString: () => USER_ID },
        password: "hashed-password",
        toObject: () => ({
          _id: USER_ID,
          name: "Budi",
          email: "budi@test.com",
          password: "hashed-password",
        }),
      });
      mockedCompare.mockResolvedValue(true);

      const req = createMockRequest({
        body: { email: "budi@test.com", password: "password123" },
      });
      const res = createMockResponse();

      await userController.login(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.cookie).toHaveBeenCalledTimes(2);

      const body = getLastJsonBody<{ user: Record<string, unknown> }>(res);
      expect(body.user).not.toHaveProperty("password");
    });
  });

  describe("getUserProfile", () => {
    it("responds 400 when the profile is missing", async () => {
      mockedFindById.mockReturnValue({
        select: jest.fn().mockResolvedValue(null),
      });

      const req = createMockRequest({ user: { _id: USER_ID } });
      const res = createMockResponse();

      await userController.getUserProfile(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({ message: "User not found" });
    });

    it("returns the profile without the password field", async () => {
      const user = { _id: USER_ID, name: "Budi", email: "budi@test.com" };
      const select = jest.fn().mockResolvedValue(user);
      mockedFindById.mockReturnValue({ select });

      const req = createMockRequest({ user: { _id: USER_ID } });
      const res = createMockResponse();

      await userController.getUserProfile(req, res, jest.fn());

      expect(mockedFindById).toHaveBeenCalledWith(USER_ID);
      expect(select).toHaveBeenCalledWith("-password");
      expect(getLastJsonBody(res)).toMatchObject({ success: true, user });
    });
  });

  describe("updateUser", () => {
    it("responds 404 when the user does not exist", async () => {
      mockedFindById.mockResolvedValue(null);

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { name: "Budi Baru" },
      });
      const res = createMockResponse();

      await userController.updateUser(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("responds 400 when the new email is already used", async () => {
      mockedFindById.mockResolvedValue({ _id: USER_ID });
      mockedFindOne.mockResolvedValue({ _id: "other-user" });

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { email: "taken@test.com" },
      });
      const res = createMockResponse();

      await userController.updateUser(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "Email already in use",
      });
    });

    it("responds 400 when nothing is provided to update", async () => {
      mockedFindById.mockResolvedValue({ _id: USER_ID });

      const req = createMockRequest({ user: { _id: USER_ID }, body: {} });
      const res = createMockResponse();

      await userController.updateUser(req, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      expect(getLastJsonBody(res)).toMatchObject({
        message: "No update data provided",
      });
    });

    it("hashes a new password before saving", async () => {
      mockedFindById.mockResolvedValue({ _id: USER_ID });
      mockedHash.mockResolvedValue("new-hashed-password");
      const select = jest.fn().mockResolvedValue({ _id: USER_ID });
      mockedFindByIdAndUpdate.mockReturnValue({ select });

      const req = createMockRequest({
        user: { _id: USER_ID },
        body: { password: "newpassword123" },
      });
      const res = createMockResponse();

      await userController.updateUser(req, res, jest.fn());

      expect(mockedHash).toHaveBeenCalledWith("newpassword123", 10);
      expect(mockedFindByIdAndUpdate).toHaveBeenCalledWith(
        USER_ID,
        { password: "new-hashed-password" },
        { new: true, runValidators: true }
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("logout", () => {
    it("clears the auth cookies", () => {
      const req = createMockRequest();
      const res = createMockResponse();

      userController.logout(req, res, jest.fn());

      expect(res.clearCookie).toHaveBeenCalledWith("token", expect.any(Object));
      expect(res.clearCookie).toHaveBeenCalledWith(
        "refreshToken",
        expect.any(Object)
      );
      expect(getLastJsonBody(res)).toEqual({
        success: true,
        message: "Logout successful",
      });
    });
  });
});
