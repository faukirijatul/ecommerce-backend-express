import type { Request, Response } from "express";

/**
 * Minimal chainable Express response mock. Every helpers returns the response
 * itself so calls like `res.status(400).json({})` keep working.
 */
export interface MockResponse extends Response {
  status: jest.Mock;
  json: jest.Mock;
  send: jest.Mock;
  cookie: jest.Mock;
  clearCookie: jest.Mock;
}

export const createMockResponse = (): MockResponse => {
  const res = {} as MockResponse;

  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  res.cookie = jest.fn().mockReturnValue(res);
  res.clearCookie = jest.fn().mockReturnValue(res);

  return res;
};

/** Express request mock with empty cookies/body/params/query by default. */
export const createMockRequest = (
  overrides: Record<string, unknown> = {}
): Request =>
  ({
    cookies: {},
    body: {},
    params: {},
    query: {},
    ...overrides,
  } as unknown as Request);

/** Reads the body passed to the last `res.json()` call. */
export const getLastJsonBody = <T = Record<string, unknown>>(
  res: MockResponse
): T => res.json.mock.calls[res.json.mock.calls.length - 1][0] as T;
