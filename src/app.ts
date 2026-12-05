import express from "express";
import "dotenv/config";
import cors from "cors";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import swaggerUi from "swagger-ui-express";

import connectDb from "./config/mongodb.js";
import { swaggerSpec } from "./config/swagger.js";
import userRouter from "./routes/user.route.js";
import productRouter from "./routes/product.route.js";
import cartRouter from "./routes/cart.route.js";
import orderRouter from "./routes/order.route.js";

const app = express();

const apiVersion = "/api/v1";

app.disable("x-powered-by");

connectDb();

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

if (process.env.NODE_ENV !== "test") {
  app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
}

const allowedOrigins = (process.env.CLIENT_URL ?? "").split(",");

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    credentials: true,
    // Cache preflight responses for a day to cut repeat OPTIONS round-trips
    maxAge: 86400,
  })
);

// Catalogue reads are public and identical for every visitor, so browsers and
// the CDN can reuse them briefly without ever serving stale data for long.
app.use((req, res, next) => {
  if (req.method === "GET" && req.path.startsWith(`${apiVersion}/products`)) {
    res.setHeader(
      "Cache-Control",
      "public, max-age=0, s-maxage=60, stale-while-revalidate=300"
    );
  }
  next();
});

app.get("/", (req, res) => {
  res.json({
    success: true,
    service: "Rupaka API",
    version: "1.0.0",
    endpoints: [
      `${apiVersion}/products`,
      `${apiVersion}/users`,
      `${apiVersion}/cart`,
      `${apiVersion}/order`,
    ],
  });
});

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.use(`${apiVersion}/users`, userRouter);
app.use(`${apiVersion}/products`, productRouter);
app.use(`${apiVersion}/cart`, cartRouter);
app.use(`${apiVersion}/order`, orderRouter);

export default app;
