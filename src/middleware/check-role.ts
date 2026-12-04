import type { RequestHandler } from "express";

import type { Role } from "../types/index.js";

export const checkRole = (role: Role): RequestHandler => {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized",
      });
    }
    next();
  };
};
