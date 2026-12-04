import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";

import User from "../models/user.model.js";
import { createToken } from "../utils/jwt.js";

export const checkAuth: RequestHandler = async (req, res, next) => {
  try {
    const token = req.cookies?.token as string | undefined;
    const refreshToken = req.cookies?.refreshToken as string | undefined;

    if (!token && !refreshToken) {
      return res
        .status(401)
        .json({ success: false, message: "Unauthorized" });
    }

    if (token) {
      try {
        const decodedToken = jwt.verify(
          token,
          process.env.JWT_SECRET as string
        ) as jwt.JwtPayload;

        const user = await User.findById(decodedToken.id);
        if (!user) {
          return res
            .status(401)
            .json({ success: false, message: "Unauthorized" });
        }

        req.user = user;
        next();
        return;
      } catch (error) {
        return res.status(403).json({
          success: false,
          message: "Invalid token",
          error: (error as Error).message,
        });
      }
    }

    if (refreshToken) {
      try {
        const decodedToken = jwt.verify(
          refreshToken,
          process.env.JWT_REFRESH_TOKEN_SECRET as string
        ) as jwt.JwtPayload;

        const user = await User.findById(decodedToken.id);
        if (!user) {
          return res
            .status(401)
            .json({ success: false, message: "Unauthorized" });
        }

        req.user = user;
        createToken(user, res);
        next();
        return;
      } catch (error) {
        return res.status(403).json({
          success: false,
          message: "Invalid token",
          error: (error as Error).message,
        });
      }
    }
  } catch (error) {
    console.log(error);
    return res.status(401).json({
      success: false,
      message: "Server Error",
      error: (error as Error).message,
    });
  }
};
