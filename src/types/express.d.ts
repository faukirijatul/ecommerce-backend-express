import type { HydratedDocument } from "mongoose";
import type { IUser } from "./index.js";

declare global {
  namespace Express {
    interface Request {
      /** Populated by the `checkAuth` middleware. */
      user?: HydratedDocument<IUser>;
    }
  }
}

export {};
