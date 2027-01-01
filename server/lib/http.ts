import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { ZodError as ZodErrorV3 } from 'zod/v3';

export class HttpError extends Error {
  status: number;
  code?: string;
  fields?: Record<string, string>;
  constructor(status: number, message: string, code?: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function parseBody<T>(schema: {parse: (data: unknown) => T}, data: unknown): T {
  try {
    return schema.parse(data);
  } catch (error) {
    if (error instanceof ZodError || error instanceof ZodErrorV3) {
      const fields: Record<string, string> = {};
      for (const issue of error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!fields[key]) fields[key] = issue.message;
      }
      throw new HttpError(422, 'Please fix the highlighted fields.', 'VALIDATION_ERROR', fields);
    }
    throw error;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code, fields: err.fields });
    return;
  }
  const anyErr = err as { code?: string; message?: string; type?: string };
  if (anyErr?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'One of the files is too large. The limit is 8 MB per file.', code: 'FILE_TOO_LARGE' });
    return;
  }
  if (anyErr?.code === 'LIMIT_UNEXPECTED_FILE') {
    res.status(422).json({ error: 'Unexpected file field. Use proof or invoice.', code: 'BAD_FILE_FIELD' });
    return;
  }
  if (anyErr?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request is too large.', code: 'REQUEST_TOO_LARGE' });
    return;
  }
  console.error('[server error]', err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.', code: 'INTERNAL_ERROR' });
}
